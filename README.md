# Learning OS

A learning workspace for any subject and level. The cloud turns each piece of course material into a study pack once. Capable devices then tutor for free and offline; other devices use the cloud automatically.

AI cost grows mainly with the amount of content, not the number of students.

Built for the #BuildHybridAI 2026 hackathon on Firebase AI Logic hybrid inference.

> **Status:** early build. The foundations exist (schemas, the Kernel, the app shell, sign-in code). Pack building, studying and the teacher console are not built yet. See [docs/](docs/README.md) for the design and [PLAN.md](PLAN.md) for the build order.

## How it works

- Every AI call goes through one Kernel built on the Firebase AI Logic SDK. It decides whether a task runs on the device or in the cloud, and records where it ran.
- The app runs on Firebase's free Spark plan with no application server.
- On-device tutoring needs Chrome 139 or later on a desktop computer with enough memory for the local model.

## Repository layout

| Path | What it is |
|---|---|
| `packages/schema` | Pack format, roles, study events (Zod) |
| `packages/kernel` | Routing rules, limits, job queue, traces |
| `apps/web` | React + Vite web app, installable from Chrome |
| `docs/` | System design, decision records, testing strategy, design system |

## Run it locally

Requirements: Node.js 20 or later, pnpm, Chrome 139 or later.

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
2. Enable Authentication (Google and Anonymous) and create a Firestore database.
3. Open AI Logic in the console, choose the Gemini Developer API, and finish the guided setup. App Check is enforced for AI Logic.
4. Copy `apps/web/.env.example` to `apps/web/.env.local` and fill in the web app's config values.
5. In local development the app prints an App Check debug token in the browser console. Register it under Security > App Check > Apps > Manage debug tokens.

Never commit `.env.local` or a debug token.

## Licence

Apache-2.0. The `LICENSE` file is added before the repository is published.
