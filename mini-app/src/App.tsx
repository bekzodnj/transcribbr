import { useRef, useState } from 'react';
import { maxAudioMiB, maxAudioSeconds } from './audio';
import { clearModels, enginePath, modelDownloadMiB } from './model';
import { useTelegram } from './telegram';
import { languages, type Language } from './tinyasr';
import { useTranscription } from './useTranscription';

const phaseLabels = {
	idle: 'Boshlash uchun audio fayl tanlang.',
	decode: 'Audio ochilmoqda…',
	engine: 'TinyASR ishga tushirilmoqda…',
	download: 'Model yuklanmoqda…',
	model: 'Model xotiraga yuklanmoqda…',
	recognition: 'Matnga aylantirilmoqda…',
	completed: 'Tayyor.',
	error: 'Jarayon tugallanmadi.',
	canceling: 'Bekor qilinmoqda…',
};
const mib = (bytes: number) => (bytes / 1024 ** 2).toFixed(1);

export function App() {
	useTelegram();
	const job = useTranscription();
	const { status, result, transcript } = job;
	const [language, setLanguage] = useState<Language>('uz-Latn');
	const [file, setFile] = useState<File>();
	const [notice, setNotice] = useState('');
	const [clearing, setClearing] = useState(false);
	const textarea = useRef<HTMLTextAreaElement>(null);
	const busy = job.busy || clearing;

	function select(next: File) {
		if (busy) return;
		setNotice('');
		setFile(next);
		void job.transcribe(next, language);
	}

	function retry() {
		if (file && !busy) {
			setNotice('');
			void job.transcribe(file, language);
		}
	}

	async function copy() {
		try {
			await navigator.clipboard.writeText(transcript);
			setNotice('Matn nusxalandi.');
		} catch {
			textarea.current?.focus();
			textarea.current?.select();
			setNotice('Matn belgilandi. Qurilmangizdagi nusxalash buyrug‘idan foydalaning.');
		}
	}

	function download() {
		const url = URL.createObjectURL(new Blob([transcript], { type: 'text/plain;charset=utf-8' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'transkript.txt';
		document.body.append(link);
		link.click();
		link.remove();
		window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
	}

	async function clearModel() {
		setClearing(true);
		try {
			job.engine.dispose();
			await clearModels();
			setNotice('Model tozalandi. Keyingi safar qayta yuklanadi.');
		} catch {
			setNotice('Brauzer model keshini tozalashga ruxsat bermadi.');
		} finally {
			setClearing(false);
		}
	}

	const progress = status.phase === 'download' && status.total ? status.received / status.total
		: status.phase === 'recognition' ? status.progress : undefined;

	return (
		<main>
			<header>
				<p className="badge">TinyASR · Tajriba</p>
				<h1>Ovozdan matnga</h1>
				<p>Audio qurilmangizda qayta ishlanadi va serverga yuborilmaydi.</p>
			</header>
			<section className="panel" aria-label="Audio">
				<label htmlFor="language">Yozuv tili</label>
				<select id="language" value={language} disabled={busy}
					onChange={(event) => setLanguage(event.target.value as Language)}>
					{Object.entries(languages).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
				</select>
				<div className="file-picker" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
					event.preventDefault();
					const dropped = event.dataTransfer.files[0];
					if (dropped) select(dropped);
				}}>
					<label htmlFor="audio">Audio faylni tanlang yoki shu yerga tashlang</label>
					<input id="audio" type="file" accept="audio/*,.ogg,.oga,.opus,.m4a,.mp3,.wav,.webm,.flac" disabled={busy}
						onChange={(event) => {
							const selected = event.currentTarget.files?.[0];
							event.currentTarget.value = '';
							if (selected) select(selected);
						}} />
				</div>
				{file && <p className="filename">{file.name}</p>}
				<p className="hint">Eng ko‘pi bilan {maxAudioSeconds / 60} daqiqa va {maxAudioMiB} MiB. Birinchi foydalanishda {modelDownloadMiB} MiB model yuklanadi.</p>
				<div role="status" aria-live="polite">
					<p>{result && !result.text ? 'Yozuvda nutq aniqlanmadi.' : phaseLabels[status.phase]}</p>
				</div>
				{job.busy && (
					<>
						<progress aria-label={phaseLabels[status.phase]} value={progress} max={1} />
						{status.phase === 'download' && <p className="hint">
							{mib(status.received)} MiB{status.total ? ` / ${mib(status.total)} MiB` : ''}
						</p>}
					</>
				)}
				{job.error && <p className="error" role="alert">{job.error}</p>}
				<div className="actions">
					{job.busy && <button type="button" onClick={job.cancel} disabled={status.phase === 'canceling'}>Bekor qilish</button>}
					{!job.busy && file && <button type="button" onClick={retry} disabled={clearing}>
						{status.phase === 'completed' ? 'Qayta transkripsiya qilish' : 'Qayta urinish'}
					</button>}
					{!job.busy && file && <button type="button" disabled={clearing} onClick={() => {
						job.reset();
						setFile(undefined);
						setNotice('');
					}}>Tozalash</button>}
				</div>
			</section>
			<section className="panel" aria-label="Matn natijasi">
				<label htmlFor="transcript">Matn</label>
				<textarea id="transcript" ref={textarea} value={transcript} rows={7}
					placeholder="Natija shu yerda ko‘rinadi." readOnly={job.busy}
					onChange={(event) => job.setTranscript(event.target.value)} />
				<div className="actions">
					<button className="primary" type="button" onClick={() => void copy()} disabled={!transcript}>Nusxalash</button>
					<button type="button" onClick={download} disabled={!transcript}>Yuklab olish (.txt)</button>
				</div>
			</section>
			{import.meta.env.DEV && result && <details className="panel">
				<summary>Sinov o‘lchovlari</summary>
				<dl>
					<dt>Til · oqimlar</dt><dd>{result.language} · {result.threads}</dd>
					<dt>Model manbasi</dt><dd>{{ memory: 'Xotira', cache: 'Kesh', download: 'Tarmoq' }[result.source]}</dd>
					{result.engineMs !== undefined && <><dt>WASM ishga tushishi</dt><dd>{result.engineMs.toFixed(0)} ms</dd></>}
					{result.downloadMs !== undefined && <><dt>Model yuklanishi</dt><dd>{result.downloadMs.toFixed(0)} ms</dd></>}
					{result.loadMs !== undefined && <><dt>Model xotiraga yuklanishi</dt><dd>{result.loadMs.toFixed(0)} ms</dd></>}
					<dt>Dekodlash</dt><dd>{result.decodeMs.toFixed(0)} ms</dd>
					<dt>Audio davomiyligi</dt><dd>{result.duration.toFixed(2)} s</dd>
					<dt>Matnga aylantirish</dt><dd>{result.recognitionMs.toFixed(0)} ms</dd>
					<dt>RTF · tezlik</dt><dd>{result.rtf.toFixed(3)} · {result.rtf > 0 ? (1 / result.rtf).toFixed(1) : '—'}×</dd>
				</dl>
			</details>}
			<footer>
				<button type="button" onClick={() => void clearModel()} disabled={busy}>Yuklangan modelni o‘chirish</button>
				<a href={`${enginePath}NOTICE.txt`}>TinyASR litsenziyasi va manbasi</a>
				<p className="hint" role="status">{notice}</p>
			</footer>
		</main>
	);
}
