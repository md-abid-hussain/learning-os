# Hand-over: where the rebuild stands (Nov 24, evening IST)

Written so another session or account can carry on without the conversation. Read [build-plan.md](build-plan.md) and [CLAUDE.md](../../CLAUDE.md) first.

## Merged to `main` (apps/app, PRs #71 to #82)

Route control and sheet, Home and omnibar, Study (Today, Learn, Cards, Map, Practice, Progress), visual blocks (flow, chart, math, table, steps, cards, quiz, callout, timeline), jobs runtime and CPU worker, Library (sources, BM25 + device rerank, cited ask, URL context and grounded search), syllabus to course with unit builds, course tutor (four modes, citations, web switch, one-tap visuals, run the other way), voice input, brand mark and wordmark.

## Open pull requests (stacked: merge in this order)

1. **#83 Accounts**: Google and email-link sign-in, guest to account upgrade keeping work (same uid), signing in to an existing account copies the guest's work across, one IndexedDB database per person (`learning-os-app-<uid>`, page reloads on a change of person), sign-out with a guest warning, account menu. Gate green. **The one review CLAUDE.md requires for sign-in code was started and stopped before it finished: run it before merging** (give a fresh reviewer `git diff origin/main...HEAD`; focus: can a guest lose work on an expired session or sign-out elsewhere, can two people's data meet on one browser, the email-link flow).
2. **Lab** (this branch, stacked on #83): `/lab` with four tabs: Usage (from the Kernel's traces, with the cost assumption printed), Compare (one prompt on the device and in the cloud with the Kernel's timings), Benchmark (the Hybrid Lab corpus on both paths, ported from `apps/web/src/lab`), Device (readiness checks and model setup). Linked from the route sheet and the account menu. Ink read/draw logic is ported (`features/study/lib/ink*.ts`) but has no UI yet.

## How to run against the real model

The default Firebase project returns App Check 403 on this machine. Copy `apps/web/.env.quota.local` to `apps/app/.env.quota.local` (git-ignored) and run `pnpm --filter @learning-os/app dev --mode quota --port 5181`. The credits project expires about Nov 24. Use `PowerShell` for `pnpm add/install` (Git Bash makes broken junctions and a bad lockfile entry). Do not put apostrophes inside long Bash heredocs (the tool drops the command): use the file tool.

## What the owner asked for next (in this order)

From the owner, relayed by the coordinator: "earlier features exist in code but are not reachable in the new app". Port with no stubs left behind, each wired into the new IA:

1. **Accounts**: done except the workspace switcher (Personal/Group/Org) and roles; learner-event sync to the account (port `apps/web/src/sync/learnerSync.ts`, `controller.ts`, `firestoreTransport.ts`; progress summaries need the pack on the server, so skip them for local packs). This is also where P12 (rules and emulator tests for courses, sources, threads) belongs.
2. **Kernel visibility**: done as the Lab (above). Missing: an `intent` row etc. in Usage is fine; the old per-task "start switches" panel (`apps/web/src/ai/startSwitches.ts`, already ported) has no UI.
3. **Snap & Solve** (`apps/web/src/snap/*`, `pages/Snap.tsx`), **ink answers** (`InkCanvas`, `InkAnswer`), **teach-back** (`study/teachback.ts`, `pages/pack/TeachBack.tsx`), **Listen audio lessons** (`apps/web/src/audio/*`, `pages/pack/Listen.tsx`), dictation in Practice answers.
4. **Classroom (P11)**: classes, invite link and QR, assignments, tests with "Marks to confirm", Insights heatmap, workspace policy (`apps/web/src/workspace/*`, `pages/workspace/*`, `exam/*`).
5. **Offline PWA shell** (`apps/web` has `pwa/` and a service worker; `apps/app` has none).
6. Then P5b (plot, geometry, code run, mermaid, sim), P9b (audio overview, Live voice tutor), P10 (extension v2), P14 cutover (delete `apps/web`, update README and claims).

## New: a landing page and sign-in front door (owner, mid-session)

Owner asked for a beautiful landing page at the front of the product, built on landing-page best practice, with React Bits / Aceternity motion, **no fake reviews or invented numbers**, then sign in / **Continue as guest**.

Plan: a `/welcome` route outside the shell (and `/` redirects there until the visitor has chosen: kv `los.entered`); hero "Paste your syllabus. Get a course." with the omnibar idea and the device-or-cloud route beam animating; how it works in three steps; the hybrid story (Gemma 4 on the device, Gemini in the cloud, both through Firebase AI Logic, with the route chip); a features grid (cited tutor, drawn answers, offline device tutoring, cards and practice); a privacy section; FAQ; final CTA with Continue as guest and Sign in. **Wording must be checked with the `claimkeeper:claims` skill**: the tracked claims that apply are `on-device-offline` (Chrome 158+, Gemma 4, about 3 GB GPU memory, other devices use the cloud), `privacy-stance` (study material is not treated as private; progress saved on the device first), `kernel-hybrid`, `cost-scales-with-content`, `on-device-languages` (English only on device), `spark-no-server`. List any new places under "Claims to register" in the PR.

## Known issues and follow-ups

- Practice (PR #146, merged): leaking pack hints are filtered, a device hint is offered on a graded written answer that is not fully right, an unmarked written draft is kept (per account), and a wrong answer shows "Why: a worked example" from the pack. Left: the post-grade hint writes no `hint_used` event (spec S3.5 says each reveal is an event); the draft is cleared before a low-confidence grade is flushed; no component test for the post-grade hint or the draft clearing on every settle route; the device grader often returns an unusable result on Gemma for written answers (the post-grade hint was not walked in the browser).
- Tutor (merged: #120 verdicts, #125 pinned sources, #130 rolling summary and deduped chips, #140 echo and verdict gate): Quiz me / Check my work write `answered` events through a structured verdict (concept number, confidence floor, wrong answers become cards); threads pin units and library sources; `tutor.summarize` folds old messages into `Thread.summary` (covered count in `kv`). Left: no undo for a wrong automatic mark or its card (needs a new event type); a wrong verdict files the miss under a pack question the learner never saw; abort/Stop during the verdict call still writes events; a long thread whose cloud run fails falls back to the device with a whole-course prompt (the echo guard catches the result; the planner should re-plan a retrieve-sized prompt); the verdict gate counts a non-question with a digit as work in Check my work; the summary and verdict calls were not checked for device vs cloud in traces.
- Syllabus: PDF and photo input are done (#100). Unit builds are still cloud only: the Pack Builder's `pack.outline` and `pack.section` are cloud-class in the Kernel policy, so building on the device is a Pack Builder tier decision (short material through `pack.quick`), not a routing flag. Needs an owner decision.
- Real-model checks not done: device inference (no on-device model in the preview), real microphone transcription, Quiz me and Check my work, the Benchmark run.
- Brand: the "L route" mark is my own design and unreviewed; the name stays "Learning OS" unless the owner says otherwise.
