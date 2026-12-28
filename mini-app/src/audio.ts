export const sampleRate = 16_000;
export const maxAudioSeconds = 5 * 60;
export const maxAudioMiB = 20;

function validateLength(seconds: number) {
	if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('Audio fayl bo‘sh.');
	if (seconds > maxAudioSeconds) throw new Error(`Audio ${maxAudioSeconds / 60} daqiqadan uzun. Qisqaroq fayl tanlang.`);
}

export function isOggOpus(buffer: ArrayBuffer) {
	const bytes = new Uint8Array(buffer);
	const firstPacket = 27 + bytes[26];
	const tag = (offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length));
	return tag(0, 4) === 'OggS' && tag(firstPacket, 8) === 'OpusHead';
}

async function mono16k(decoded: AudioBuffer) {
	if (decoded.numberOfChannels === 1 && decoded.sampleRate === sampleRate) {
		return decoded.getChannelData(0).slice();
	}
	const context = new OfflineAudioContext(1, Math.ceil(decoded.duration * sampleRate), sampleRate);
	const source = context.createBufferSource();
	source.buffer = decoded;
	source.connect(context.destination);
	source.start();
	return (await context.startRendering()).getChannelData(0).slice();
}

async function decodeOpus(file: Blob, signal: AbortSignal) {
	const { OggOpusDecoderWebWorker } = await import('ogg-opus-decoder');
	const bytes = new Uint8Array(await file.arrayBuffer());
	signal.throwIfAborted();
	const decoder = new OggOpusDecoderWebWorker();
	try {
		await decoder.ready;
		signal.throwIfAborted();
		const { channelData, samplesDecoded, sampleRate: rate } = await decoder.decodeFile(bytes);
		signal.throwIfAborted();
		validateLength(samplesDecoded / rate);
		const buffer = new AudioBuffer({ numberOfChannels: channelData.length, length: samplesDecoded, sampleRate: rate });
		channelData.forEach((channel, index) => buffer.getChannelData(index).set(channel));
		return mono16k(buffer);
	} finally {
		// The package sends a cleanup request before terminating its worker.
		void decoder.free().catch(() => undefined);
	}
}

export async function decodeAudio(file: Blob, signal: AbortSignal) {
	if (!file.size) throw new Error('Audio fayl bo‘sh.');
	if (file.size > maxAudioMiB * 1024 ** 2) throw new Error(`Audio hajmi ${maxAudioMiB} MiB dan katta.`);
	if (typeof OfflineAudioContext !== 'function') throw new Error('Bu brauzer audio faylni mahalliy ocha olmaydi.');

	const bytes = await file.arrayBuffer();
	signal.throwIfAborted();
	const oggOpus = isOggOpus(bytes);
	let decoded: AudioBuffer;
	try {
		// decodeAudioData resamples to the context rate; stereo is mixed below.
		decoded = await new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(bytes);
	} catch {
		signal.throwIfAborted();
		if (oggOpus) return decodeOpus(file, signal);
		throw new Error('Audio faylni ochib bo‘lmadi. OGG/Opus, WAV, MP3 yoki M4A formatini sinab ko‘ring.');
	}
	validateLength(decoded.duration);
	signal.throwIfAborted();
	return mono16k(decoded);
}
