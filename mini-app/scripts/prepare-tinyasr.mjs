import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';

const assets = JSON.parse(await readFile(new URL('../tinyasr-assets.json', import.meta.url), 'utf8'));
const root = new URL(`https://raw.githubusercontent.com/dkaraush/tinyasr/${assets.revision}/`);
const output = new URL(`../public/tinyasr/${assets.revision}/`, import.meta.url);

function sha256(bytes) {
	return createHash('sha256').update(bytes).digest('hex');
}

async function download(url, expectedHash) {
	const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
	if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
	const bytes = Buffer.from(await response.arrayBuffer());
	if (sha256(bytes) !== expectedHash) throw new Error(`${url}: SHA-256 mismatch`);
	return bytes;
}

async function writeAsset(file, bytes) {
	const temporary = new URL(`${file.pathname}.${process.pid}.part`, file);
	await writeFile(temporary, bytes);
	await rename(temporary, file);
}

async function prepareEngine() {
	const [demo, wasm, vadGzip, license, sileroLicense] = await Promise.all([
		download(new URL('web/index.html', root), assets.demoSha256),
		download(new URL('web/tinyasr.wasm', root), assets.wasmSha256),
		download(new URL('models/silero_vad.onnx.gz', root), assets.vadGzipSha256),
		download(new URL('LICENSE', root), assets.licenseSha256),
		download(
			`https://raw.githubusercontent.com/snakers4/silero-vad/${assets.sileroLicenseRevision}/LICENSE`,
			assets.sileroLicenseSha256,
		),
	]);
	const blocks = ['threads-src', 'worker-src'].map((id) => {
		const script = demo.toString('utf8').match(new RegExp(`<script id="${id}" type="text/plain">([\\s\\S]*?)</script>`));
		if (!script) throw new Error(`Missing upstream worker block: ${id}`);
		return script[1];
	});
	const notice = [
		'TinyASR by dkaraush and contributors — GPL-3.0-or-later (LICENSE).',
		`Revision and source: https://github.com/dkaraush/tinyasr/tree/${assets.revision}`,
		'The worker concatenates the unmodified threads-src and worker-src blocks from web/index.html.',
		'The unmodified WASM is from web/tinyasr.wasm; build instructions are in web/build.sh.',
		'Silero VAD is from models/silero_vad.onnx.gz (see SILERO-LICENSE).',
	].join('\n');

	await mkdir(output, { recursive: true });
	await Promise.all([
		writeAsset(new URL('tinyasr.worker.js', output), `/*\n${notice}\n*/\n${blocks.join('\n')}`),
		writeAsset(new URL('tinyasr.wasm', output), wasm),
		writeAsset(new URL('silero_vad.onnx', output), gunzipSync(vadGzip)),
		writeAsset(new URL('LICENSE', output), license),
		writeAsset(new URL('SILERO-LICENSE', output), sileroLicense),
		writeAsset(new URL('NOTICE.txt', output), `${notice}\n`),
	]);
	console.log(`Prepared TinyASR engine at ${output.pathname}`);
}

async function prepareModel() {
	const directory = new URL('../.tinyasr-models/', import.meta.url);
	const name = `${assets.model.file}.gz`;
	const file = new URL(name, directory);
	const existing = await readFile(file).catch((error) => {
		if (error.code !== 'ENOENT') throw error;
	});
	if (!existing || sha256(existing) !== assets.model.gzipSha256) {
		const bytes = await download(new URL(`models/${name}`, root), assets.model.gzipSha256);
		await mkdir(directory, { recursive: true });
		await writeAsset(file, bytes);
	}
	console.log(`Verified Uzbek model at ${file.pathname} (outside the production assets)`);
}

const [option, ...extra] = process.argv.slice(2);
if (extra.length || (option && option !== '--model')) {
	throw new Error('Usage: npm run prepare:tinyasr [-- --model]');
}
await (option === '--model' ? prepareModel() : prepareEngine());
