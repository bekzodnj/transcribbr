import type { Job } from './types';

export interface ScribeResult {
	text: string;
	duration?: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object';
}

// Third-party ElevenLabs model proxied by AI Gateway. It requires Unified
// Billing credits and a gateway ID; Cloudflare supplies the provider key.
export async function transcribeWithScribe(
	ai: Ai, audio: string, job: Job, gatewayId = 'default',
): Promise<ScribeResult> {
	const file = `data:${job.mimeType};base64,${audio}`;
	// Scribe accepts a data URI up to 25 MB; base64 grows the payload by ~33%.
	if (file.length > 25_000_000) throw new Error('Scribe input exceeds the 25 MB data URI limit');
	const result = await ai.run('elevenlabs/scribe-v3', {
		file,
		...(job.audioLanguage && job.audioLanguage !== 'auto' ? { language_code: job.audioLanguage } : {}),
		timestamps_granularity: 'none',
		numbers_format: 'digits',
	}, { gateway: { id: gatewayId } }).catch((error: unknown) => {
		// Provider errors may echo audio or transcript content; keep it out of logs.
		const code = error instanceof Error ? /^(?:Ai\w*Error:\s*)?(\d{4}):/.exec(error.message)?.[1] : undefined;
		throw new Error(`Scribe transcription failed${code ? ` (AI Gateway code ${code})` : ''}`);
	});
	if (!isObject(result) || result.state !== 'Completed' || !isObject(result.result)) {
		throw new Error('Scribe transcription did not complete');
	}
	const text = result.result.text;
	if (typeof text !== 'string') throw new Error('Scribe response did not contain a text field');
	const duration = result.result.audio_duration_secs;
	return {
		text: text.trim(),
		...(typeof duration === 'number' && Number.isFinite(duration) ? { duration } : {}),
	};
}
