import assets from '../tinyasr-assets.json';
import { withDeadline } from './deadline';

const cachePrefix = 'transcribbr-tinyasr-models-';
const cacheName = `${cachePrefix}${assets.revision}`;
const cacheTimeout = 5_000;
export const modelFile = assets.model.file;
export const modelDownloadMiB = (assets.model.gzipBytes / 1024 ** 2).toFixed(1);
export const enginePath = `${import.meta.env.BASE_URL}tinyasr/${assets.revision}/`;
export const modelUrl = import.meta.env.VITE_MODEL_URL?.trim()
	|| `https://raw.githubusercontent.com/dkaraush/tinyasr/${assets.revision}/models/${modelFile}.gz`;

type DownloadProgress = (received: number, total?: number) => void;

async function readBytes(stream: ReadableStream<Uint8Array>, limit: number, progress?: (received: number) => void) {
	let received = 0;
	return new Response(stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
		transform(chunk, controller) {
			received += chunk.byteLength;
			if (received > limit) throw new Error('Model fayli kutilganidan katta.');
			progress?.(received);
			controller.enqueue(chunk);
		},
	}))).arrayBuffer();
}

export async function unpackModel(buffer: ArrayBuffer): Promise<ArrayBuffer> {
	const bytes = new Uint8Array(buffer);
	const gzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
	if (gzip && typeof DecompressionStream !== 'function') {
		throw new Error('Bu brauzer gzip modelini ocha olmaydi. Telegram yoki brauzerni yangilang.');
	}
	let decoded = buffer;
	if (gzip) {
		try {
			decoded = await readBytes(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip')), assets.model.decodedBytes);
		} catch {
			throw new Error('Model arxivi buzilgan. Qayta urining.');
		}
	}
	const digest = decoded.byteLength === assets.model.decodedBytes
		? await crypto.subtle.digest('SHA-256', decoded)
		: null;
	const hash = digest && Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
	if (hash !== assets.model.decodedSha256) {
		throw new Error('O‘zbek modeli buzilgan yoki versiyasi mos emas. Model manbasini tekshiring va qayta urining.');
	}
	return decoded;
}

export async function getModel(signal: AbortSignal, progress: DownloadProgress) {
	// All mirrors must contain the same pinned model. Use an origin-local cache key.
	const key = new URL(`${enginePath}${modelFile}`, location.href).href;
	const lookup = await withDeadline(signal, cacheTimeout, async () => {
		const cache = await globalThis.caches?.open(cacheName);
		return { cache, cached: await cache?.match(key) };
	}).catch(() => undefined);
	const { cache, cached } = lookup ?? {};
	signal.throwIfAborted();
	if (cached?.body) {
		const body = cached.body;
		try {
			const buffer = await withDeadline(signal, 2 * cacheTimeout, async () => {
				return unpackModel(await readBytes(body, assets.model.decodedBytes));
			});
			signal.throwIfAborted();
			return { buffer, source: 'cache' } as const;
		} catch {
			signal.throwIfAborted();
			// A later successful put overwrites the entry even if eviction fails.
			await withDeadline(signal, cacheTimeout, async () => cache?.delete(key)).catch(() => undefined);
		}
	}

	signal.throwIfAborted();
	const started = performance.now();
	progress(0);
	let downloaded: ArrayBuffer;
	try {
		downloaded = await withDeadline(signal, 180_000, async (transferSignal) => {
			const response = await fetch(modelUrl, { credentials: 'omit', cache: 'no-store', signal: transferSignal });
			if (!response.ok || !response.body) {
				throw new Error(`Modelni yuklab bo‘lmadi (HTTP ${response.status}).`);
			}
			const contentLength = Number(response.headers.get('Content-Length'));
			return readBytes(response.body, assets.model.decodedBytes, (received) => {
				if (!transferSignal.aborted) progress(received, received <= contentLength ? contentLength : undefined);
			});
		});
	} catch (error) {
		signal.throwIfAborted();
		if (error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError')) {
			throw new Error('Model yuklanmadi. Internet ulanishini tekshirib, qayta urining.');
		}
		throw error;
	}
	const downloadMs = performance.now() - started;
	const buffer = await unpackModel(downloaded);
	signal.throwIfAborted();
	await withDeadline(signal, cacheTimeout, async () => cache?.put(key, new Response(downloaded))).catch(() => undefined);
	signal.throwIfAborted();
	return { buffer, source: 'download', downloadMs } as const;
}

export async function clearModels() {
	if (!globalThis.caches) return;
	await withDeadline(undefined, cacheTimeout, async () => {
		const names = await caches.keys();
		await Promise.all(names.filter((name) => name.startsWith(cachePrefix)).map((name) => caches.delete(name)));
	});
}
