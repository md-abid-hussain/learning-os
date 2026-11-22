# Learning OS

A learning workspace for any subject and level. The cloud turns each piece of course material into a study pack once. Capable devices then tutor for free and offline; other devices use the cloud automatically.

AI cost grows mainly with the amount of content, not the number of students.

Built for the #BuildHybridAI 2026 hackathon on Firebase AI Logic hybrid inference.

> **Status:** early build. The foundations exist (schemas, the Kernel, the app shell, sign-in code). Pack building, studying and the teacher console are not built yet. See [docs/](docs/README.md) for the design and [PLAN.md](PLAN.md) for the build order.

## How it works

- Every AI call goes through one Kernel built on the Firebase AI Logic SDK. It decides whether a task runs on the device or in the cloud, and records where it ran.
- The app runs on Firebase's free Spark plan with no application server.
- On-device tutoring needs Chrome 158 or later (with the Gemma 4 flag) on a desktop computer with enough GPU memory for the local model.

## Repository layout

| Path | What it is |
|---|---|
| `packages/schema` | Pack format, roles, study events (Zod) |
| `packages/kernel` | Routing rules, limits, job queue, traces |
| `apps/web` | React + Vite web app, installable from Chrome |
| `docs/` | System design, decision records, testing strategy, design system |

## Run it locally

Requirements: Node.js 20 or later, pnpm, Chrome 158 or later.

```bash
pnpm install
```

```bash
pnpm test
```

```bash
pnpm dev
```

Without configuration the app shows a setup screen. To connect it to Firebase:

1. Create a Firebase project and add a Web app.
2. Enable Authentication (Google, Anonymous and Email link) and create a Firestore database.
3. Open AI Logic in the console, choose the Gemini Developer API, and finish the guided setup. App Check is enforced for AI Logic.
4. Copy `apps/web/.env.example` to `apps/web/.env.local` and fill in the web app's config values.
5. In local development the app prints an App Check debug token in the browser console. Register it under Security > App Check > Apps > Manage debug tokens.

Never commit `.env.local` or a debug token.

### Without a Firebase project: local emulators

To try the signed-in screens without the live project, run the app against the Firebase Emulator Suite. Authentication and Firestore connect to the emulators (ports in `firebase.json`), App Check is skipped, and no `.env.local` is needed. Requires Java 21 or later for the Firestore emulator.

```bash
pnpm --filter @learning-os/web dev:emulators
```

This starts the Auth and Firestore emulators and then the app at http://localhost:5173. The Emulator UI is at http://localhost:4000. Emulator data is wiped when you stop it. To connect an app you started yourself (`pnpm dev`), set `VITE_USE_EMULATORS=true` in `apps/web/.env.local`. Emulator mode is development only: a production build refuses to build with it set.

Sign in as a guest ("Try as a guest") to see a Personal workspace created. The on-device model and the cloud model are not available in this mode, so AI answers fail; every other screen works. Developer-only routes, such as the Kernel lab at `/w/<workspace id>/dev/kernel`, are on in `pnpm dev` and off in a production build unless `VITE_ENABLE_DEV_ROUTES=true`.

## Licence

Apache-2.0. The `LICENSE` file is added before the repository is published.
