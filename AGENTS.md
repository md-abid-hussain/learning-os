# AGENTS.md: how any coding agent works on Learning OS

This file is for every agent (Claude Code, Cursor, Codex, Copilot and others). **[CLAUDE.md](CLAUDE.md) is the rulebook** (hard rules, the build workflow, when to review, when to stop). This file adds what an agent needs around it: the map of the repo, the tools, Linear, the Firebase projects and how to test on the real on-device model. If the two ever disagree, CLAUDE.md wins.

## What the product is

Learning OS is a hybrid-AI learning platform for Google's #BuildHybridAI 2026 hackathon. The cloud builds a "Learning Pack" once per piece of material; Chrome's built-in Gemma 4 model tutors each learner on the device, for free and offline. Every AI call goes through one Kernel on the Firebase AI Logic hybrid SDK and shows where it ran.

Deadlines: feature freeze **Nov 27, 2026**; submission Nov 30, 2:00 PM PT (Dec 1, 3:30 AM IST); judging Dec 10–16.

Start here: [PLAN.md](PLAN.md), [docs/README.md](docs/README.md), [system design](docs/architecture/system-design.md), [decision records](docs/architecture/adr/), [screen specs](docs/design/screen-specs.md), [design system](docs/design/design-system.md), [Firebase projects](docs/dev/firebase-projects.md).

## Repo map

| Path | What |
|---|---|
| `apps/app` | The web app and installable PWA: React 19, Vite, shadcn/ui, Firebase 13 |
| `packages/kernel` | Every AI call: routing (`policy.ts` is the device/cloud task table), adapters, queue, traces, agent runner |
| `packages/learner-model` | Event-sourced learner state: mastery, FSRS cards, plan. Local-first, synced |
| `packages/pack-builder` | Material → Learning Pack pipeline, subject profiles |
| `packages/schema` | Shared types and Firestore document schemas (shared contract: additive changes only) |
| `firestore.rules`, `firestore.indexes.json`, `tests/rules` | Security rules (the only authorisation layer) and their emulator tests |
| `prompts/`, `remoteconfig.template.json` | Prompts and Remote Config defaults (never deploy the template) |
| `.claims/` | Tracked product claims (claimkeeper) |
| `design/`, `docs/design/` | Feature map, screen specs, design system |

## Hard rules (summary; full list in CLAUDE.md)

- **Never deploy** anything to a live Firebase project (rules, indexes, hosting, Remote Config). The owner deploys. `--dry-run` is fine.
- **Never commit or print secrets:** `apps/app/.env.local`, App Check debug tokens, keys. The debug token appears in the browser console in dev mode: never copy it into a file, a PR, a screenshot or a report.
- **No server, no billing, no AI outside Firebase AI Logic.** Every AI call from a screen goes through the Kernel. Outside AI or search services (Linkup, ElevenLabs, OpenAI…) are not allowed in the app.
- **Branch + pull request** for every change; never push to `main`, never force-push, never skip hooks.
- Stay inside the paths your task names. Shared contracts (`packages/schema`, Kernel public types): small additive changes only, called out in the PR.
- Product wording must match the tracked claims (see "Claims" below).
- Never handle the owner's passwords, sign-ins or payment details. Console steps (enabling providers, creating databases, registering tokens) are the owner's: list them, don't attempt them.

## Commands

| What | Command |
|---|---|
| Install | `pnpm install --frozen-lockfile` (plain `pnpm install` only when you change dependencies, and commit the lockfile) |
| Tests, all packages | `pnpm test` |
| Types | `pnpm typecheck` |
| Web build | `pnpm build` |
| Rules tests (emulator) | `pnpm run test:rules` |
| Dev server, own project | `pnpm dev` → http://localhost:5180 (the next free port from 5180 if taken) |
| Dev server, emulators only | `VITE_USE_EMULATORS=true` in `apps/app/.env.local`, then `pnpm dev` (start the Auth and Firestore emulators with `pnpm firebase emulators:start --only auth,firestore`) |
| Firebase CLI (not installed globally) | `pnpm firebase <args>` or `npx -y firebase-tools@latest <args>` |

Run the gate (install, test, typecheck, plus build / rules tests when relevant) before review and before merge, not after every edit.

**Ports:** the owner and their testing agent use 5173, 5174 and 9222 (Chrome remote debugging). Parallel sessions preview on 5180 or higher. Stop the dev servers and emulators you start.

## Firebase projects and accounts

Two projects, two Google accounts. Details and the one-time setup: [docs/dev/firebase-projects.md](docs/dev/firebase-projects.md).

| Alias | Project | Purpose |
|---|---|---|
| `own` / `default` | `learning-os-ai` | The real product. Everything that must survive judging. |
| `credits` | `fb-ailogic26vrt-3333` | Hackathon credits account (second one, from Nov 27, 2026): paid models, AI calls only. About four days. |

A `403` from App Check means the debug token is not registered in that project. A permission error from the CLI means the CLI account does not match the project.

## Testing on the real on-device model

Unit tests use the fake model adapter (structure, not wording). For anything AI-facing, also say in the PR what ran against a real model.

- The on-device model is **Chrome's built-in Gemma 4** (the hackathon's "Gemini Nano 4"), Chrome 158 or later.
- Flags (`chrome://flags`): Enabled `gemma4-for-built-in-ai`, `prompt-api-multimodal-input`, `prompt-api-sampling-mode`. Leave `decisions-api` at **Default** (it forces the CPU backend).
- On the owner's PC Chrome must be started with `--disable-features=OnDeviceModelForceCpuBackend` to use the GPU.
- Check: `chrome://on-device-internals` → `gemma4_component` Ready; after a prompt, Event Logs shows "Loading model [gemma4_gpu_high_tier_model] on backend [GPU]".
- Measured on the owner's GPU: first word about 1 s, short answers about 2 s.
- **Automated browsers:** Playwright's bundled Chromium and Cursor's in-app browser have no Gemma 4, so on-device tests there are meaningless. Chrome also refuses remote debugging on the default profile. Launch a dedicated profile instead and reuse it:

  ```
  "C:\Program Files\Google\Chrome\Application\chrome.exe" --user-data-dir=C:\chrome-ai-test --remote-debugging-port=9222 --disable-features=OnDeviceModelForceCpuBackend
  ```

  Set the flags once in that profile, let Gemma 4 download once (about 3.3 GB), then connect over CDP (`connectOverCDP("http://localhost:9222")`). For every AI answer, open the trace and record device or cloud.
- Report test results by the IDs in the manual checklist (A1–L5) when the owner gives you that list.

## Linear

Progress is tracked in Linear: workspace `md-abid-hussain`, team key **MD**, project **Learning OS**.

- **Milestones:** `M0 · Validation`, `W1 · Foundations` … `W7 · Reach and proof`, `S · Submission`.
- **Labels:** one area label (`web`, `data`, `ai`, `design`, `docs`, `ops`). Add `owner-action` and assign the owner for steps only they can do (deploys, console settings, accounts, video, submission).
- **Priority:** 1 time-critical, 2 must, 3 should, 4 could (optional polish).
- **States:** Backlog → Todo → In Progress → **In Review** (PR open) → **Done** (PR merged). Attach the PR link to the issue.
- **Follow-ups:** one Linear issue per follow-up you leave, in the same project. If you have no Linear access, list them in your final report.

## Skills and tools

Use the ones that fit the task; you don't need all of them.

| Need | Use |
|---|---|
| Product wording (README, docs, UI copy, prompts) | `claimkeeper:claims` skill; `claims_in <file>` before editing, `claims_check` before finishing |
| Firebase AI Logic, hybrid inference, App Check | `firebase-ai-logic-basics` skill |
| Firestore data, queries, indexes | `firebase-firestore` skill |
| Security rules | `firestore-rules-creation`, then `firebase-security-rules-auditor` |
| Auth, Remote Config, Hosting, Analytics | `firebase-auth-basics`, `firebase-remote-config-basics`, `firebase-hosting-basics`, `firebase-analytics` |
| Modern browser APIs (built-in AI, dialogs, PWA, forms, a11y) | `modern-web-guidance` skill, first |
| Chrome extension work | `modern-web-guidance:chrome-extensions` |
| Code review (risky PRs only, see CLAUDE.md) | `code-review` skill at medium effort, in a fresh subagent |
| Security-sensitive changes | `security-review` checklist inside the same review |
| UI copy, accessibility | `design:ux-copy`, `design:accessibility-review` |
| GitHub | `gh` CLI (PRs, reviews, checks) |
| Firebase CLI | `pnpm firebase …` (read-only and `--dry-run` only for agents) |

Project skills live in `.claude/skills/` (Firebase skills, installed for this project only).

## Claims

Product claims are tracked with claimkeeper in `.claims/`. You may not change what a claim means; that is the owner's decision. Rewording with the same meaning is fine. The claims tool reads the main checkout, so in a worktree list new places in your PR under "Claims to register" (claim id, file, exact wording) instead of registering them.

## Finishing a task

Follow CLAUDE.md §4–6: gate green, review only if the change is risky, merge with `gh pr merge <n> --squash --match-head-commit <sha>` when allowed (some waves say "open the PR and stop"; follow your brief), update Linear, and end with a short report: merged or stopped, PR link, what was verified and how, what was not, follow-ups.
