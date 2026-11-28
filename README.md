# Learning OS

A learning workspace for any subject and level. The cloud turns each piece of course material into a study pack once. Capable devices then tutor for free and offline; other devices use the cloud automatically.

AI cost grows mainly with the amount of content, not the number of students.

Built for the #BuildHybridAI 2026 hackathon on Firebase AI Logic hybrid inference. Judges: start with the [5-minute tour](docs/JUDGES.md).

## Why it is an "OS"

Learning OS is one small operating layer under many study tools, not a chatbot with tabs.

- **One Kernel.** Every AI call, from every screen, goes through one Kernel built on the Firebase AI Logic SDK (`packages/kernel`). Screens never call a model themselves.
- **Four inference modes.** The Kernel uses all four Firebase AI Logic modes: prefer on-device, only on-device, prefer cloud, and only cloud. It picks one per task from the task, the device, the connection and the workspace policy, and falls back when it must.
- **When the cloud does not answer.** If a cloud call fails, or gives no first word within about 20 seconds, a task the device can do runs once on the device instead, and the screen says so. Work that only the cloud can do (building a course, web research) shows its error instead.
- **When the device does not start.** If the on-device model cannot start a session (twice, one retry in between) or is busy with another window, a task that may move runs once in the cloud and the route sheet says why. A task that may not move (a device-only workspace, offline, or the daily cloud allowance used up) says the model could not start and to try again, and the cloud is not called.
- **The route chip.** Every AI result shows where it ran (this device or the cloud) and why. The top-bar control opens a sheet with the last calls, the speed and the daily cloud allowance, and any call can be run the other way.
- **Workspaces and roles.** One account can belong to many workspaces (Personal, Group, Organisation) with four roles: Owner, Admin, Teacher, Learner. A class can be set to keep AI on devices and to cap each learner's cloud use; the Kernel enforces both.
- **No server.** The app runs on Firebase's free Spark plan with no application server. App Check is enforced for AI calls.

## What you can do

- **Paste a syllabus, get a course.** Outline and roadmap, built in the cloud once, then studied from the learner's own material.
- **Ask the course tutor.** Four modes, answers that cite your sources, and drawn answers (diagrams, flows, charts, worked steps).
- **Study.** Lessons with other ways to explain, flashcards with spaced review (a card can be removed without losing your review history, and a tutor mark can be undone), graded practice with hints that do not give the answer away, teach-back, a concept map, progress and a today queue.
- **Library.** Add files, links and notes, search across them, import web pages, with citations.
- **Snap and Solve, handwriting, voice.** Read a photo or handwriting, dictate a question, listen to an audio lesson.
- **Classroom.** Share a course as a class, join by link or QR, assign, tests with marks to confirm, a dashboard, and a class policy.
- **Lab.** Pick a concept from your units and get a hands-on exercise with code to run, a simulation, a plot or a figure; your answer is checked.
- **Device and cloud** (in Settings). Usage, a side-by-side run on the device and in the cloud, a benchmark of marking, explaining, hints and search, and a check of whether this device is ready, which shows the typical first word separately from the first answer after opening the app (the model loading).
- **Installable and offline.** A Chrome-installable app whose shell works offline. Actions that need the cloud say so when you are offline, and some wait until you are back online. Offline in a browser with no on-device model, reading, flashcards and multiple-choice practice still work; questions to the tutor and explanations cannot be answered (the tutor says so) or wait until you are back online. The welcome page checks whether this browser can run the on-device model.
- **Chrome extension** (`apps/extension`): capture a page or a selection and continue in the app.

## Run it

Requirements: Node.js 20 or later, pnpm, Chrome 158 or later.

```bash
pnpm install
```

```bash
pnpm dev
```

The app opens at http://localhost:5180. Without Firebase configuration it still runs and keeps everything on the device. To connect it to Firebase:

1. Create a Firebase project and add a Web app.
2. Enable Authentication (Google, Anonymous and Email link) and create a Firestore database.
3. Open AI Logic in the console, choose the Gemini Developer API, and finish the guided setup. App Check is enforced for AI Logic.
4. Copy `apps/app/.env.example` to `apps/app/.env.local` and fill in the web app's config values.
5. In local development the app prints an App Check debug token in the browser console. Register it under Security > App Check > Apps > Manage debug tokens.

Never commit `.env.local` or a debug token.

Other commands: `pnpm test`, `pnpm typecheck`, `pnpm build` (production build in `apps/app/dist`), `pnpm preview`.

To try the signed-in screens without a live project, `VITE_USE_EMULATORS=true` in `apps/app/.env.local` connects Authentication and Firestore to the Firebase emulators and skips App Check. AI answers are not available in that mode.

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

## Measured numbers

Full method, date and machine: [docs/validation/measured-2026-11-25.md](docs/validation/measured-2026-11-25.md).

- **On-device speed (2026-11-25, Lab Compare, three runs on a Windows laptop with an RTX 4080 GPU):** median 1.3 s to the first word and 1.9 s for the whole answer to a two-sentence explanation.
- **On-device quality (2026-11-25, Lab Benchmark):** 19 of 20 marks within one of a person's marks; 0 of 10 hints gave the answer away.
- **Cloud timings and the share of tasks run on the device could not be measured on the new app that day** because the cloud was blocked by App Check. The last measurements that include them are from 2026-11-23 on the previous app: on the Hybrid Lab, first word 1.2 s on the device and 3.7 s in the cloud for marking; 23% of one profile's tasks over 7 days ran on the device (40 of 177).

## Limits

- On-device answers are produced in English only; requests in other languages are answered by the cloud, and the app says so plainly.
- On-device input is limited to about 9K tokens on the web.
- Study material is not treated as private. Progress is saved on the device first, synced to the learner's account, and visible to the teachers of the workspace; on-device-only handling is a workspace policy option, not the default. Original source files stay on the uploader's device. A guest's work stays on that device and is not uploaded; sign in to keep it across devices. Personal notes and highlights sync to the signed-in learner's own account, including notes made while a class workspace is open.
- On-device tutoring needs a capable desktop Chrome; the numbers above come from one machine.
- Cloud budget limits are advisory and applied by the app, because there is no server.

## Repository layout

| Path | What it is |
|---|---|
| `apps/app` | The web app (React, Vite), installable from Chrome |
| `apps/extension` | Chrome extension |
| `packages/kernel` | Routing, limits, traces, the four inference modes |
| `packages/schema` | Pack format, roles, study events |
| `packages/*` | Learner model, pack builder, jobs, retrieval, visuals, workers |
| `tests/rules` | Firestore rules tests (emulator) |
| `docs/` | System design, decision records, testing strategy, design system |

## Licence

Apache-2.0. See [LICENSE](LICENSE).
