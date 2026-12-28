import { sampleRate } from './audio';
import { withDeadline } from './deadline';
import { enginePath, getModel, modelFile } from './model';

export const languages = {
	'uz-Latn': 'O‘zbekcha (lotin)',
	'uz-Cyrl': 'Ўзбекча (кирилл)',
	'uz-Latin-Russian': 'O‘zbekcha + русский',
} as const;
export type Language = keyof typeof languages;

export type Word = { text: string; start: number; end: number; join?: boolean };
type RecognitionEvent = { type: 'commit' | 'replace'; words: Word[] };
type WorkerRequest =
	| { type: 'init'; wasm: ArrayBuffer; vad: ArrayBuffer; threads: 1 }
	| { type: 'model'; file: string; buf: ArrayBuffer }
	| { type: 'file'; file: string; lang: Language; x: Float32Array<ArrayBuffer> };
type WorkerResponse =
	| { type: 'ready'; threads: number }
	| { type: 'loaded'; file: string; ms: number }
	| { type: 'events'; ev: RecognitionEvent[] }
	| { type: 'progress'; done: number; lang: Language }
	| { type: 'filedone'; rtf: number; lang: Language }
	| { type: 'error'; text: string };
type Completion = 'ready' | 'loaded' | 'filedone';

export type Update =
	| { phase: 'engine' | 'model' }
	| { phase: 'download'; received: number; total?: number }
	| { phase: 'recognition'; progress?: number };

// Minimal module with a v128 SIMD instruction (i8x16.splat).
const simdProbe = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 8, 1, 6, 0, 65, 0, 253, 15, 11]);

export function assembleText(words: Word[]) {
	return words.reduce((text, word) => text + (!text || word.join ? '' : ' ') + word.text, '');
}

async function engineAsset(name: string, signal: AbortSignal) {
	try {
		const response = await fetch(`${enginePath}${name}`, { signal });
		if (!response.ok || response.headers.get('Content-Type')?.includes('text/html')) throw new Error();
		return await response.arrayBuffer();
	} catch {
		signal.throwIfAborted();
		throw new Error(`TinyASR faylini yuklab bo‘lmadi: ${name}.`);
	}
}

function exchange<T extends Completion>(
	worker: Worker, request: WorkerRequest, transfer: Transferable[], expected: T, signal: AbortSignal,
	onUpdate?: (response: WorkerResponse) => void,
): Promise<Extract<WorkerResponse, { type: T }>> {
	signal.throwIfAborted();
	return new Promise((resolve, reject) => {
		const crash = () => fail(new Error('TinyASR to‘xtab qoldi. Qayta urining.'));
		const abort = () => fail(signal.reason);
		const timer = window.setTimeout(
			() => fail(new Error('TinyASR javob bermadi. Qisqaroq audio bilan qayta urining.')),
			expected === 'filedone' ? 300_000 : 60_000,
		);
		const receive = ({ data }: MessageEvent<WorkerResponse>) => {
			if (data.type === 'error') {
				fail(new Error(`TinyASR: ${data.text.split('\n')[0]}`));
			} else if (data.type === expected) {
				cleanup();
				resolve(data as Extract<WorkerResponse, { type: T }>);
			} else {
				onUpdate?.(data);
			}
		};
		function cleanup() {
			window.clearTimeout(timer);
			signal.removeEventListener('abort', abort);
			worker.removeEventListener('message', receive);
			worker.removeEventListener('error', crash);
			worker.removeEventListener('messageerror', crash);
		}
		function fail(error: unknown) {
			cleanup();
			reject(error);
		}
		worker.addEventListener('message', receive);
		worker.addEventListener('error', crash);
		worker.addEventListener('messageerror', crash);
		signal.addEventListener('abort', abort);
		try {
			worker.postMessage(request, transfer);
		} catch (error) {
			fail(error);
		}
	});
}

export class TinyAsr {
	private worker?: Worker;
	private busy = false;

	async transcribe(
		audio: Float32Array<ArrayBuffer>, language: Language, signal: AbortSignal, report: (update: Update) => void,
	) {
		if (this.busy) throw new Error('Bitta audio fayl allaqachon qayta ishlanmoqda.');
		if (!window.isSecureContext || typeof Worker !== 'function' || typeof WebAssembly !== 'object'
			|| !WebAssembly.validate(simdProbe)) {
			throw new Error('TinyASR uchun HTTPS (yoki localhost), Web Worker va WebAssembly SIMD kerak. Brauzerni yangilang.');
		}
		this.busy = true;
		let source: 'cache' | 'download' | 'memory' = 'memory';
		let engineMs: number | undefined;
		let loadMs: number | undefined;
		let downloadMs: number | undefined;
		try {
			if (!this.worker) {
				report({ phase: 'engine' });
				const started = performance.now();
				const [wasm, vad] = await withDeadline(signal, 60_000, (assetSignal) => Promise.all([
					engineAsset('tinyasr.wasm', assetSignal), engineAsset('silero_vad.onnx', assetSignal),
				]));
				signal.throwIfAborted();
				const worker = new Worker(`${enginePath}tinyasr.worker.js`);
				this.worker = worker;
				const discard = (event: Event) => {
					event.preventDefault();
					if (this.worker === worker) this.dispose();
				};
				worker.addEventListener('error', discard);
				worker.addEventListener('messageerror', discard);
				await exchange(worker, { type: 'init', wasm, vad, threads: 1 }, [wasm, vad], 'ready', signal);
				engineMs = performance.now() - started;

				const model = await getModel(signal, (received, total) => report({ phase: 'download', received, total }));
				source = model.source;
				downloadMs = 'downloadMs' in model ? model.downloadMs : undefined;
				report({ phase: 'model' });
				if (this.worker !== worker) throw new Error('TinyASR to‘xtab qoldi. Qayta urining.');
				const loaded = await exchange(worker, { type: 'model', file: modelFile, buf: model.buffer },
					[model.buffer], 'loaded', signal);
				loadMs = loaded.ms;
			}

			report({ phase: 'recognition' });
			const duration = audio.length / sampleRate;
			let progress = 0;
			const words: Word[] = [];
			const result = await exchange(this.worker, { type: 'file', file: modelFile, lang: language, x: audio },
				[audio.buffer], 'filedone', signal, (response) => {
					if (response.type === 'events') {
						for (const event of response.ev) {
							if (event.type === 'replace') words.length = 0;
							if (event.type === 'commit' || event.type === 'replace') {
								for (const word of event.words) words.push(word);
							}
						}
					} else if (response.type === 'progress') {
						progress = Math.max(progress, response.done);
						report({ phase: 'recognition', progress });
					}
				});
			return {
				text: assembleText(words), words, duration, language, threads: 1, source,
				engineMs, downloadMs, loadMs, recognitionMs: result.rtf * duration * 1000, rtf: result.rtf,
			};
		} catch (error) {
			this.dispose();
			throw error;
		} finally {
			this.busy = false;
		}
	}

	dispose() {
		this.worker?.terminate();
		this.worker = undefined;
	}
}
