# Learning OS

A learning workspace for any subject and level. The cloud turns each piece of course material into a study pack once. Capable devices then tutor for free and offline; other devices use the cloud automatically.

AI cost grows mainly with the amount of content, not the number of students.

Built for the #BuildHybridAI 2026 hackathon (Web/Chrome) on Firebase AI Logic hybrid inference: Gemma 4 in Chrome on the device, Gemini in the cloud.

- **Try it:** https://learning-os-ai.web.app in desktop Chrome. Continue as a guest; no account needed. Judges: the [5-minute tour](docs/JUDGES.md).
- **Demo video (under 3 minutes):** _link added at submission_

## What it does

1. **Describe what you need to learn.** One sentence, a syllabus or a link becomes a planned course; a goal that names several subjects becomes one course per subject.
2. **The cloud builds each unit once.** Lessons at three depths, worked examples, diagrams, practice and flashcards.
3. **Study on your device.** Gemma 4 grades written answers, draws diagrams and answers the tutor's questions on the device, also offline. A wrong practice answer becomes a flashcard.
4. **Every AI result shows where it ran** (this device or the cloud) and why, and can be run the other way.
5. **The Chrome extension** captures any web page, then summarizes it, answers questions about it and explains a selection on the device, and saves passages to Notes.

More: [features](docs/FEATURES.md) · [how hybrid inference works here](docs/HOW-IT-WORKS.md).

## Where Firebase AI Logic is called

Every AI call goes through one Kernel (`packages/kernel`). Its Firebase adapter, [`apps/app/src/kernel/firebaseAdapter.ts`](apps/app/src/kernel/firebaseAdapter.ts), imports `firebase/ai` and calls `getGenerativeModel` with the hybrid inference modes; the extension uses the same adapter. App Check, Authentication, Firestore and Remote Config are used alongside it.

## Run it locally

Node.js 20 or later and pnpm:

```bash
pnpm install
pnpm dev
```

The app opens at http://localhost:5180 and runs without Firebase configuration, keeping everything on the device. Firebase setup, the Chrome flags for the on-device model and the extension: [docs/SETUP.md](docs/SETUP.md).

Checks: `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm run test:rules` (Firestore emulator).

## Documentation

| | |
|---|---|
| [Setup](docs/SETUP.md) | Firebase project, environment, Chrome flags, extension, emulators |
| [Features](docs/FEATURES.md) | Everything the app and extension do |
| [How it works](docs/HOW-IT-WORKS.md) | The Kernel, inference modes, fallbacks, measured numbers, limits |
| [Judges' tour](docs/JUDGES.md) | Five minutes through hybrid inference in the hosted app |
| [Hackathon notes](docs/HACKATHON.md) | Rules checklist, what was built when, third-party code and tools |
| [Architecture](docs/README.md) | System design, decision records, design system, testing strategy |

## Repository layout

| Path | What it is |
|---|---|
| `apps/app` | The web app (React, Vite), installable from Chrome |
| `apps/extension` | Chrome extension (Manifest V3) |
| `packages/kernel` | Routing, limits, traces, the inference modes |
| `packages/*` | Schema, learner model, pack builder, jobs, retrieval |
| `prompts/` | Prompt files, versioned |
| `tests/rules` | Firestore security rules tests (emulator) |
| `docs/` | Documentation |

## Licence

Apache-2.0. See [LICENSE](LICENSE).
