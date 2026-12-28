# TinyASR Mini App experiment

Select an Uzbek audio file in a browser or from the Mini App. Web Audio decodes it to mono 16 kHz Float32 PCM; a lazy Opus decoder handles Ogg/Opus files when native decoding fails. A dedicated browser Worker runs single-threaded TinyASR WASM with Silero VAD and reuses the loaded Uzbek model. The same model offers Latin, Cyrillic, and Uzbek/Russian modes. The app shows download and recognition progress and lets you cancel, retry, edit, copy, or save the transcript.

Audio and transcripts remain on the device. Only the model is persisted in the browser's versioned cache. Only static assets, the model, and (on a Telegram launch) Telegram's JS SDK need network requests. There is no inference service, Mini App audio endpoint, or third-party analytics. The Mini App can process subsequent files without a connection while the page and model are loaded, subject to availability of the codec assets. It does not install an offline app shell.

## Run on your Mac

Use Node.js 22.12+ (tested with 24) and npm. From the repository root:

```sh
npm ci --prefix mini-app
npm --prefix mini-app run prepare:tinyasr
npm --prefix mini-app run dev
```

Open the localhost URL printed by Vite. Choose your writing mode and select an audio file. The first transcription downloads the pinned 32.6 MiB Uzbek model; the engine, WASM and VAD are prepared separately. Open **Sinov o‘lchovlari** in dev mode for model source, timings and recognition speed.

```sh
npm --prefix mini-app test
npm --prefix mini-app run build
npm --prefix mini-app run preview
```

`build` prepares the pinned engine, type-checks, and writes `mini-app/dist/`. The version manifest [`tinyasr-assets.json`](tinyasr-assets.json) pins [the upstream source](https://github.com/dkaraush/tinyasr/tree/39021c5372df3d311c9968583c60331e03ab097b). The prep script verifies SHA-256 digests and concatenates the upstream `web/index.html` blocks `threads-src` and `worker-src` verbatim. It pairs them with upstream `web/tinyasr.wasm` and extracts `models/silero_vad.onnx.gz`. The pinned worker expects one `lang` and sends `ready`, `loaded`, and `filedone`. The baseline WASM requires SIMD128, but needs no relaxed SIMD, shared memory, or cross-origin isolation headers. See the [upstream browser demo](https://dkaraush.github.io/tinyasr/web/) and [build script](https://github.com/dkaraush/tinyasr/blob/39021c5372df3d311c9968583c60331e03ab097b/web/build.sh).

### Choose where the model is served

- **Default:** the browser fetches GitHub's raw `models/uz.tzf.gz` at the pinned commit. It returned HTTP 200, CORS `*`, and a 34,192,850-byte payload in testing. Repeated downloads also hit an HTTP 429; use the local file or a mirror if the host throttles requests.
- **Local Vite dev:** run `npm --prefix mini-app run prepare:tinyasr -- --model`, then start Vite with `VITE_MODEL_URL=/.tinyasr-models/uz.tzf.gz npm --prefix mini-app run dev`. The verified file stays outside `public/` and `dist/`. Use the default URL or a public HTTPS mirror for production/preview builds.
- **Hugging Face alternative:** set `VITE_MODEL_URL` to `https://huggingface.co/TelegramMessenger/TinyASR/resolve/7a22af6ecb5b28aab96afb92be6b528b079a4d7d/models/uz.tzf.gz?download=true`. This exact GET returned a gzip file through a CORS-enabled CDN redirect. The gzip wrappers differ, but both yield the same SHA-256 of decoded TZF bytes. The Safetensors checkpoint is a different artifact.
- **R2 for a controlled deployment:** once redistribution is cleared, upload the prepared `mini-app/.tinyasr-models/uz.tzf.gz` to a public [R2 custom domain](https://developers.cloudflare.com/r2/buckets/public-buckets/), for example at `tinyasr/39021c5/uz.tzf.gz`. Use a new path when bytes change. Set `Content-Type: application/gzip` and `Cache-Control: public, max-age=31536000, immutable` without `Content-Encoding` for the stored gzip file. Under [R2 CORS](https://developers.cloudflare.com/r2/buckets/cors/), allow `GET` from the exact Pages/preview origin(s), and point `VITE_MODEL_URL` to the full public object URL. No Worker binding is needed.

Change `VITE_MODEL_URL` in the shell or `mini-app/.env.local`, then restart Vite or rebuild. `VITE_*` values are public. The app detects gzip even when the host uses HTTP content encoding and rejects decoded bytes that don't match the pinned model. A corrupt cache entry is removed and fetched again. **Yuklangan modelni o‘chirish** clears both the in-memory model and this app's model caches. If a browser evicts cached models or prevents writing them, the loaded model remains usable until the worker is reset or the page closes.

## Existing bot and Telegram

The root is a separate npm/TypeScript project with strict Worker types. `src/index.ts` handles `/health`, authenticated webhooks, queues and cron; `src/bot.ts` handles private-chat commands, D1-backed preferences, audio admission and translations. `wrangler.jsonc` has D1 (`DB`), Queues (`TRANSCRIPTIONS` and its dead-letter queue), Workers AI (`AI`), and an hourly cleanup. No static assets, R2, KV, or Durable Objects are configured. The existing deploy entry point is `npm run deploy` with Wrangler; `npm run bot:webhook` registers the webhook and `npm run db:migrate:*` applies D1 migrations. No checked-in CI deployment workflow was found. The root uses Vitest with a Workers pool and Prettier/EditorConfig; there is no separate lint command.

To run the Worker locally, use a development `.dev.vars` based on `.dev.vars.example` and run:

```sh
npm ci
npm run db:migrate:local
npm run dev -- --local
curl http://localhost:8787/health
```

For a quick Telegram launch test with a separate development bot: use `.env.example` for `.env`, set the development `BOT_TOKEN` and `MINI_APP_URL` to your HTTPS preview URL, then run `npm run dev:bot`. Use a bot with no active webhook. The polling dev runner exercises commands; queue-backed transcription belongs to the Worker path.

Set `MINI_APP_URL` in `.dev.vars` for a local Worker or add it to the staging Worker's `vars` in `wrangler.jsonc` (and run `npm run cf-typegen` if adding that binding to config). The app only needs this variable to enable the launcher. In a private chat, type `/transcribe` and tap the resulting inline Web App button. The button requires an HTTPS URL and doesn't need a BotFather menu or main-app change. For discoverability, a test bot can manually use BotFather's Main Mini App settings for a profile button or a `t.me` launch link. A default menu button is another option, but the existing bot explicitly sets the per-chat menu to commands when syncing settings, so the inline command is less disruptive. See [Telegram Mini Apps](https://core.telegram.org/bots/webapps) and [grammY's InlineKeyboard](https://grammy.dev/ref/core/inlinekeyboard).

To test a real Telegram voice message:

1. Record a 10–30-second Uzbek voice note in **Saved Messages**. Save the original on Telegram Desktop (use the voice message's context menu if available) and keep the `.ogg`/`.oga` file. Transfer it to the target device if needed.
2. Select that file in the local browser, then in the HTTPS Mini App launched via `/transcribe`. If testing locally against a Worker, use a development bot with the correct Telegram webhook credentials and a reachable HTTPS URL.
3. Check that the progress updates, that the transcript can be edited/copied, and that running again uses the model already in memory. Relaunch to check the cache. Use DevTools to confirm that the audio and transcript aren't in any requests.
4. Repeat on Telegram iOS, Android and Desktop and compare with desktop Safari and Chrome. Try both writing scripts, mixed speech, noise, silence, and longer recordings on phones. Record first-use download and warm inference separately.

The first experiment handles files picked by the user. Microphone recording and importing a message directly from chat are follow-ups. A forwarded-audio implementation would need a short-lived user-bound reference and a private streaming endpoint that validates Telegram `initData` server-side; the [hosted Telegram `getFile` limit](https://core.telegram.org/bots/api#getfile) is 20 MB.

## Cloudflare Pages preview

After confirming redistribution terms, create a **separate** Pages project. With Git integration, use root directory `mini-app`, build command `npm run build`, and output directory `dist`. Set the build environment to Node.js 22.12+ and set `VITE_MODEL_URL` only when using a mirror. Connect a preview branch for the experiment. Alternatively, upload the built `mini-app/dist` to a dedicated [Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) project using the dashboard or `wrangler pages deploy mini-app/dist --project-name <project> --branch tinyasr-preview` after signing in. Point the development bot at the preview's HTTPS URL.

[Pages caps individual static assets at 25 MiB](https://developers.cloudflare.com/pages/platform/limits/#file-size). The model stays external; the current WASM and VAD fit comfortably. Pages keeps the experiment on a separate release path. [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/) could serve the Vite build alongside the bot with a single deployment and same-origin API, but the webhook/health routes would need deliberate routing and the [static file cap is still 25 MiB](https://developers.cloudflare.com/workers/platform/limits/#static-assets). No migration or production deployment is needed for this test.

## Test results and limitations

On an Apple M1 MacBook Air, headless Chrome 159 and Playwright WebKit 27.2 ran the actual WASM engine against human Uzbek speech from [Google FLEURS](https://huggingface.co/datasets/google/fleurs) (`uz_uz` test, `10014255987590674947.wav`, CC BY 4.0), converted to mono Ogg/Opus and M4A/AAC for the browser checks. The 13.68-second Ogg clip produced recognizable text, including “Siz şuningdek özingiznikidan boşqa hukumatlar maslahatini olişni xohlaşingiz mumkin.” The audio contains “Siz, shuningdek, o‘zingiznikidan boshqa hukumatlar maslahatini olishni xohlashingiz mumkin …”; the current model uses different Latin spelling and occasionally substitutes a word.

| Sample run | Decode | Model download | Load into WASM | Recognition | RTF |
|---|---:|---:|---:|---:|---:|
| Chrome, first Ogg (local model host) | 66 ms | 302 ms | 214 ms | 1,209 ms | 0.088 |
| Chrome, Ogg with forced decoder fallback and cached model | 83 ms | — | 140 ms | 1,142 ms | 0.084 |
| Playwright WebKit, first Ogg (Hugging Face model host) | 261 ms | 2,106 ms | 143 ms | 1,523 ms | 0.111 |

These are individual measurements, not device or accuracy benchmarks. Chrome checks covered cached reuse across reloads, in-memory reuse, corruption recovery, cancellation, copy, TXT download, silence, invalid inputs, and GET-only network traffic. The production preview also recognized all three Uzbek modes and recovered from a blocked first model download. Playwright WebKit reused the model across reloads in a persistent profile but downloaded it again in an ephemeral profile. Installed Safari and Telegram's Android/iOS/Desktop WebViews have not been verified. This fixture was encoded to Telegram's common codec but was not recorded in Telegram. A native codec failure falls back locally for Ogg/Opus only. Support for MP3, AAC, WAV, FLAC and WebM depends on the client. The app caps files at 20 MiB and checks for five minutes of decoded audio; Web Audio may allocate a full decoded buffer before it can check duration, so start with short clips on phones.

The root Worker suite passed 81 tests, the frontend suite passed 3 tests, and root type-checking, the production Vite build, and the Wrangler dry run succeeded.

The [upstream benchmark](https://github.com/dkaraush/tinyasr/blob/39021c5372df3d311c9968583c60331e03ab097b/README.md#benchmarks) reports FLEURS / Common Voice WER of 10.1% / 6.6% for Latin, 10.0% / 6.9% for Cyrillic, and 9.7% / 6.8% for mixed. Next, measure accuracy, memory and cold/warm timing on real Telegram messages, then decide whether to add microphone recording or the authenticated forwarded-audio path.

## Licenses and redistribution

The pinned TinyASR repository states **GPL-3.0-or-later** for its engine and model files and asks distributors to release the source of apps using them. Hugging Face labels its model repository **GPL-3.0**. Prep preserves attribution, the GPL license, the exact source revision and build references; it also includes the Silero VAD **MIT** license. `ogg-opus-decoder` and `opus-decoder` are MIT packages, `codec-parser` is LGPL-3.0-or-later, and the compiled Opus codec has its own BSD-style notices.

Before sharing a hosted build or mirroring model files, review the combined Mini App's licensing and provide applicable notices and access to the exact corresponding source for the distributed versions (including app/worker changes, build instructions and scripts, and covered decoder dependencies). Review the model card and training-data attribution, including upstream's YODAS and Uzbek model credits. Separate Pages/R2 hosting doesn't remove redistribution obligations. This experiment has not been published.
