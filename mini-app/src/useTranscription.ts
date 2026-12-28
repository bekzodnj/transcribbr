import { useEffect, useRef, useState } from 'react';
import { decodeAudio } from './audio';
import { withDeadline } from './deadline';
import { TinyAsr, type Language, type Update } from './tinyasr';

type Result = Awaited<ReturnType<TinyAsr['transcribe']>> & { decodeMs: number };
type Status = Update | { phase: 'idle' | 'decode' | 'completed' | 'error' | 'canceling' };

export function useTranscription() {
	const [engine] = useState(() => new TinyAsr());
	const running = useRef<AbortController | null>(null);
	const [status, setStatus] = useState<Status>({ phase: 'idle' });
	const [transcript, setTranscript] = useState('');
	const [result, setResult] = useState<Result>();
	const [error, setError] = useState('');

	useEffect(() => () => {
		const job = running.current;
		running.current = null;
		job?.abort();
		engine.dispose();
	}, [engine]);

	function reset() {
		setStatus({ phase: 'idle' });
		setTranscript('');
		setResult(undefined);
		setError('');
	}

	async function transcribe(file: File, language: Language) {
		if (running.current) return;
		const job = new AbortController();
		running.current = job;
		reset();
		setStatus({ phase: 'decode' });
		try {
			const start = performance.now();
			const samples = await withDeadline(job.signal, 60_000, (signal) => decodeAudio(file, signal));
			const decodeMs = performance.now() - start;
			job.signal.throwIfAborted();
			const result = await engine.transcribe(samples, language, job.signal, (update) => {
				if (!job.signal.aborted) setStatus(update);
			});
			job.signal.throwIfAborted();
			setTranscript(result.text);
			setResult({ ...result, decodeMs });
			setStatus({ phase: 'completed' });
		} catch (error) {
			if (running.current !== job) return;
			if (job.signal.aborted) {
				reset();
			} else {
				setStatus({ phase: 'error' });
				setError(error instanceof DOMException && error.name === 'TimeoutError'
					? 'Jarayon vaqti tugadi. Qisqaroq audio bilan qayta urining.'
					: error instanceof Error ? error.message : 'Audio faylni matnga aylantirib bo‘lmadi.');
			}
		} finally {
			if (running.current === job) running.current = null;
		}
	}

	function cancel() {
		if (!running.current) return;
		setStatus({ phase: 'canceling' });
		running.current.abort();
	}

	const busy = !['idle', 'completed', 'error'].includes(status.phase);
	return { status, busy, error, result, transcript, setTranscript, transcribe, cancel, reset, engine };
}
