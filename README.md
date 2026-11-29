<p align="center">
  <img src="docs/images/hero.png" alt="Learning OS: any course, built once, tutored on your device. A tutor answer marked 'Answered on device, Gemma 4 in Chrome, 2.0 s' with no internet." width="100%">
</p>

# Learning OS

![Licence: Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-121316?style=flat-square)
![Firebase AI Logic](https://img.shields.io/badge/Firebase_AI_Logic-hybrid_inference-121316?style=flat-square)
![Gemini Nano 4 on device](https://img.shields.io/badge/Gemini_Nano_4-on_device-3CCFB2?style=flat-square)
![Gemini in the cloud](https://img.shields.io/badge/Gemini-in_the_cloud-A3A2FF?style=flat-square)
![Web and Chrome extension](https://img.shields.io/badge/platform-Web_%2B_Chrome_extension-121316?style=flat-square)

A learning workspace for any subject and level. The cloud turns each piece of course material into a study pack once. Capable devices then tutor for free and offline; other devices use the cloud automatically.

AI cost grows mainly with the amount of content, not the number of students.

Built for the #BuildHybridAI 2026 hackathon (Web/Chrome) on Firebase AI Logic hybrid inference: Gemini Nano 4 on the device, Gemini in the cloud. Chrome's built-in model is Gemma 4, so the app labels on-device answers "Gemma 4 in Chrome".

- **Try it:** https://learning-os-ai.web.app in desktop Chrome. Continue as a guest; no account needed. Judges: the [5-minute tour](docs/JUDGES.md).
- **Demo video (2:50):** https://www.youtube.com/watch?v=W6cSzFFqgrQ
- **Chrome extension, no build needed:** [download the zip](https://github.com/md-abid-hussain/learning-os/releases/latest/download/learning-os-extension.zip), unzip it and load it unpacked ([steps](docs/SETUP.md#the-chrome-extension)).
- **Run it yourself:** `pnpm install` then `pnpm dev` ([setup](docs/SETUP.md)).

<table>
  <tr>
    <td><img src="apps/app/public/landing/new-course-dark.webp" alt="New course: describe what you need to learn"></td>
    <td><img src="apps/app/public/landing/lesson-dark.webp" alt="A lesson with depths, worked examples and formulas"></td>
    <td><img src="apps/app/public/landing/practice-dark.webp" alt="Practice with grading and hints"></td>
  </tr>
  <tr>
    <td align="center">Plan a course from one sentence</td>
    <td align="center">Lessons at three depths</td>
    <td align="center">Practice with hints and checks</td>
  </tr>
</table>

## What it does

1. **Describe what you need to learn.** One sentence, a syllabus or a link becomes a planned course; a goal that names several subjects becomes one course per subject.
2. **The cloud builds each unit once.** Lessons at three depths, worked examples, diagrams, practice and flashcards.
3. **Study on your device.** Gemini Nano 4 grades written answers, draws diagrams and answers the tutor's questions on the device, also offline. A wrong practice answer becomes a flashcard.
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
| [Judges' tour](docs/JUDGES.md) | Five minutes through hybrid inference |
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
