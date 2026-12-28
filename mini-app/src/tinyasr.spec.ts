import { afterEach, describe, expect, it, vi } from 'vitest';
import { isOggOpus } from './audio';
import { TinyAsr, type Update } from './tinyasr';

const { model } = vi.hoisted(() => ({ model: vi.fn() }));
vi.mock('./model', () => ({ getModel: model, modelFile: 'uz.tzf', enginePath: '/tinyasr/' }));

class TestWorker extends EventTarget {
	static instances: TestWorker[] = [];
	postMessage = vi.fn();
	terminate = vi.fn();
	constructor() {
		super();
		TestWorker.instances.push(this);
	}
	send(data: object) {
		this.dispatchEvent(new MessageEvent('message', { data }));
	}
}

function run(engine: TinyAsr, signal = new AbortController().signal) {
	return engine.transcribe(new Float32Array(16_000), 'uz-Latn', signal, () => {});
}

async function startRecognition(index = 0) {
	await vi.waitFor(() => expect(TestWorker.instances[index]?.postMessage).toHaveBeenCalledWith(
		expect.objectContaining({ type: 'init', threads: 1 }), expect.any(Array),
	));
	const worker = TestWorker.instances[index];
	expect(model).not.toHaveBeenCalled();
	worker.send({ type: 'ready', threads: 1 });
	await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(
		expect.objectContaining({ type: 'model', file: 'uz.tzf' }), expect.any(Array),
	));
	expect(worker.postMessage).toHaveBeenCalledTimes(2);
	worker.send({ type: 'loaded', file: 'uz.tzf', ms: 1 });
	await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(
		expect.objectContaining({ type: 'file', lang: 'uz-Latn' }), expect.any(Array),
	));
	return worker;
}

function setup() {
	vi.stubGlobal('Worker', TestWorker);
	vi.stubGlobal('window', { isSecureContext: true, setTimeout, clearTimeout });
	vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(8))));
	model.mockResolvedValue({ buffer: new ArrayBuffer(8), source: 'cache' });
}

afterEach(() => {
	vi.unstubAllGlobals();
	model.mockReset();
	TestWorker.instances = [];
});

describe('TinyASR worker protocol', () => {
	it('waits for acknowledgments, forwards progress, and reuses the loaded model', async () => {
		setup();
		const engine = new TinyAsr();
		const updates: Update[] = [];
		const job = engine.transcribe(new Float32Array(16_000), 'uz-Latn', new AbortController().signal, (update) => {
			updates.push(update);
		});
		const worker = await startRecognition();
		const words = [
			{ text: 'Salom', start: 0, end: 0.4 }, { text: 'dunyo', start: 0.4, end: 0.8 },
			{ text: '!', start: 0.8, end: 0.9, join: true },
		];
		worker.send({ type: 'events', ev: [{ type: 'commit', words }] });
		worker.send({ type: 'progress', done: 0.5 });
		await expect(run(engine)).rejects.toThrow('allaqachon');
		worker.send({ type: 'filedone', rtf: 0.1 });
		await expect(job).resolves.toMatchObject({ text: 'Salom dunyo!', words, duration: 1, source: 'cache', recognitionMs: 100 });
		expect(updates).toContainEqual({ phase: 'recognition', progress: 0.5 });
		const second = run(engine);
		worker.send({ type: 'filedone', rtf: 0.1 });
		await expect(second).resolves.toMatchObject({ text: '', source: 'memory' });
		expect(model).toHaveBeenCalledTimes(1);
		engine.dispose();
	});

	it('rejects on cancel or crash and can start a fresh worker', async () => {
		setup();
		const engine = new TinyAsr();
		const controller = new AbortController();
		const canceled = expect(run(engine, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
		const worker = await startRecognition();
		controller.abort();
		await canceled;
		expect(worker.terminate).toHaveBeenCalledOnce();

		model.mockClear();
		const retry = expect(run(engine)).rejects.toThrow('to‘xtab qoldi');
		const fresh = await startRecognition(1);
		expect(fresh).not.toBe(worker);
		fresh.dispatchEvent(new Event('error', { cancelable: true }));
		await retry;
		expect(fresh.terminate).toHaveBeenCalledOnce();
	});
});

it('recognizes the Opus identification packet in Ogg, independently of the filename', () => {
	const bytes = new Uint8Array(37);
	const encoder = new TextEncoder();
	bytes.set(encoder.encode('OggS'));
	bytes[26] = 2;
	bytes.set(encoder.encode('OpusHead'), 29);
	expect(isOggOpus(bytes.buffer)).toBe(true);
	expect(isOggOpus(bytes.buffer.slice(0, 27))).toBe(false);
	bytes.set(encoder.encode('vorbis'), 29);
	expect(isOggOpus(bytes.buffer)).toBe(false);
});
