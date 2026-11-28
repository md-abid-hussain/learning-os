# Setup

## Run the app

Requirements: Node.js 20 or later, pnpm, Chrome 158 or later.

```bash
pnpm install
pnpm dev
```

The app opens at http://localhost:5180. Without Firebase configuration it still runs and keeps everything on the device.

Other commands: `pnpm test`, `pnpm typecheck`, `pnpm build` (production build in `apps/app/dist`), `pnpm preview`, `pnpm run test:rules` (Firestore rules against the emulator).

## Connect it to Firebase

1. Create a Firebase project and add a Web app.
2. Enable Authentication (Google, Anonymous and Email link) and create a Firestore database.
3. Open AI Logic in the console, choose the Gemini Developer API, and finish the guided setup. App Check is enforced for AI Logic.
4. Copy `apps/app/.env.example` to `apps/app/.env.local` and fill in the web app's config values.
5. In local development the app prints an App Check debug token in the browser console. Register it under Security > App Check > Apps > Manage debug tokens.

Never commit `.env.local` or a debug token.

To try the signed-in screens without a live project, `VITE_USE_EMULATORS=true` in `apps/app/.env.local` connects Authentication and Firestore to the Firebase emulators and skips App Check. AI answers are not available in that mode.

The Firestore rules and indexes are in `firestore.rules` and `firestore.indexes.json`; the Remote Config template (model names and pacing) is `remoteconfig.template.json`.

## Chrome setup for on-device tutoring

On-device tutoring needs Chrome 158 or later (with the Gemma 4 flag) on a desktop computer with enough GPU memory for the local model; about 3 GB of GPU memory is recommended and 20 GB of free disk to install it. Other devices use the cloud automatically.

In `chrome://flags`:

| Flag | Setting |
|---|---|
| `gemma4-for-built-in-ai` | Enabled |
| `prompt-api-multimodal-input` | Enabled |
| `prompt-api-sampling-mode` | Enabled |
| `decisions-api` | Default |

Restart Chrome, then open Settings, Device and cloud, Device in the app: it shows whether the model is ready, and downloads it once if not.

To make the model use the GPU, start Chrome with the switch `--disable-features=OnDeviceModelForceCpuBackend`.

## The Chrome extension

**No build needed:** download [learning-os-extension.zip](https://github.com/md-abid-hussain/learning-os/releases/latest/download/learning-os-extension.zip) from the [latest release](https://github.com/md-abid-hussain/learning-os/releases/latest) and unzip it. In `chrome://extensions`, switch on **Developer mode**, choose **Load unpacked** and pick the unzipped folder. It is the production build for the hosted app (https://learning-os-ai.web.app). Summarize, ask and explain run on the device, so they need Chrome 158 or later with the flags above. App Check cannot run inside an extension, so while App Check is enforced for AI Logic on the hosted project, the extension's "Use the cloud for this" option is refused; everything on the device keeps working.

Or build it and load it as an unpacked extension (`chrome://extensions`, Developer mode, **Load unpacked**): the build commands, environment variables and permissions are in [apps/extension/README.md](../apps/extension/README.md#build-and-load).

Use it on a website: click the Learning OS button in the toolbar, then **Capture this page**. Highlight text and right-click for **Explain this**, **Quiz me on this** or **Save to library**. Saved passages appear in the app's Notes.
