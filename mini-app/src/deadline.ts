export async function withDeadline<T>(
	signal: AbortSignal | undefined, milliseconds: number, run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
	signal?.throwIfAborted();
	const controller = new AbortController();
	const cancel = () => controller.abort(signal?.reason);
	const timer = setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), milliseconds);
	signal?.addEventListener('abort', cancel);
	let rejectAbort: () => void = () => {};
	const interrupted = new Promise<never>((_, reject) => {
		rejectAbort = () => reject(controller.signal.reason);
		controller.signal.addEventListener('abort', rejectAbort);
	});
	try {
		return await Promise.race([interrupted, run(controller.signal)]);
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener('abort', cancel);
		controller.signal.removeEventListener('abort', rejectAbort);
		controller.abort();
	}
}
