# TinyASR local handoff

Run these commands from the repository root with Node.js 22.12+.

## First-time setup

```sh
npm ci --prefix mini-app
npm --prefix mini-app run prepare:tinyasr
```

This installs the frontend dependencies and prepares the TinyASR engine.

## Start the app

**Use the default hosted model:**

```sh
npm --prefix mini-app run dev
```

The browser downloads the Uzbek model from GitHub on first use and caches it.

**Serve the model from your Mac instead:**

```sh
npm --prefix mini-app run prepare:tinyasr -- --model
VITE_MODEL_URL=/.tinyasr-models/uz.tzf.gz npm --prefix mini-app run dev
```

The first command downloads the model once; on later runs, use only the second command.

Open the localhost URL printed by Vite and pick an audio file. Recognition runs in the browser in both modes. Press `Ctrl+C` to stop Vite.

See the [full README](README.md) for bot setup and deployment.
