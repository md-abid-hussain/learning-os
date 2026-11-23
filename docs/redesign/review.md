# Redesign review: what is wrong with Learning OS today

**Date:** 2026-11-23 · **Status:** for owner decision · **Scope:** the whole app (`apps/web`, `apps/extension`, `packages/*`, `firestore.rules`), judged by what a hackathon judge sees in the first three minutes.
**Related:** [product-spec.md](product-spec.md) · [design-direction.md](design-direction.md) · [architecture.md](architecture.md) · [build-plan.md](build-plan.md)

## How this review was done, and its limit

I read the routes, shell, navigation, the first-run screens (`Today`, `Welcome`, `Library`, `PackHome`), the Kernel policy, the sync and pack code, the extension, the validation log ([spikes.md](../validation/spikes.md)) and the existing [design review](../design/review.md). I also measured the code (below).

**I did not walk the running app.** Starting the dev server from this session was denied by the permission layer, so there are no screenshots and no first-hand visual findings. Where this document says something about look and feel, it follows from what the code does (what renders on the first screen, which motion libraries exist, how many places show AI state), and from the owner's own verdict on Nov 23 ("design way worst", "looks really least AI"). Treat the visual findings as inferred, and the structural ones as verified.

Size of what exists: `apps/web` 36,000 lines (plus 10,900 of tests), about 45 routes; `packages/kernel` 2,300; `learner-model` 2,000; `pack-builder` 2,700; `schema` 1,000; `apps/extension` 550.

## Verdict

The engine is better than the product. The Kernel, learner model and pack pipeline are tested and reasonable. The product on top of them is a B2B admin console with a tutor inside it: it opens on an empty plan, hides its AI in sub-pages, and asks a student to learn workspaces, roles and packs before getting any value. It was designed to be "a desk, not a chatbot", and a judge looking for "what AI can really do" sees a desk.

## Top 12 problems, ranked by impact on a judge's first 3 minutes

| # | Problem | Evidence | Impact |
|---|---|---|---|
| 1 | **The first screen shows nothing AI-related.** A new user lands on Today, which renders "No study plan yet", a model-download card and three ghost buttons. The only sample content is one school-algebra pack ("Linear equations", Math 8). An engineering student sees nothing about their own world. | `pages/Today.tsx` empty state; `pages/Welcome.tsx` `SAMPLES` has one entry | Critical. The 3-minute window is spent on an empty state. |
| 2 | **There is no AI front door.** Asking is a panel inside the Learn screen of one pack (`pack/AskPanel.tsx`). The command palette exists but is a hidden shortcut. Nothing says "ask or add anything". The product's best ideas (research, listen, teach-back, concept map, study coach) sit two or three clicks down a pack. | `routes` in `App.tsx`: `research` is in no dock; palette opens by `?palette=1` | Critical. This is exactly "it doesn't do what AI could do". |
| 3 | **Content comes in through a form, one source at a time.** `builder/NewPack.tsx` (573 lines) builds a pack from one upload. There is no course, no syllabus, no "paste your semester". The Library is a flat list of packs. | `NewPack.tsx`, `Library.tsx`, schema has `Pack` but no course | Critical. The owner's headline scenario (paste a syllabus, get the semester) cannot be expressed in the data model. |
| 4 | **The information architecture is organised around organisations, not around studying.** A learner dock has 6 items, a teacher 7, an owner or admin 11, plus a workspace switcher, Plan, Policy, Usage, Members, Invites, Batches. Personal/Group/Organisation and four roles are the first concept a user meets. | `shell/nav.ts` (`LEARNER`, `TEACHER`, `ADMIN`); `shell/WorkspaceSwitcher.tsx`, `UpgradeDialog.tsx` | High. Judges do not buy seats; the B2B scaffolding competes with the demo for screen space and attention. |
| 5 | **Study is organised around packs, not around a goal.** Learn, Practice, Cards, Map and Listen are sub-routes of one pack. "I have an exam in 12 days, what do I do today" is not a first-class path, and nothing links a pack to a course or a date. | `App.tsx` pack routes; `study/today.ts` builds a plan only from packs | High. |
| 6 | **Device and cloud state is scattered across seven components.** `StatusBar`, `StatusChips`, `ModelStatus`, `RunBadge`, `TraceDrawer`, `WhatRunsWhere`, `ShareMeter`, `QueueIndicator`. No single always-visible control shows where the next call will run, why, and lets the user change it. This is the criterion judges score. | `components/ai/*`, `shell/Status*.tsx` | High. The best technical idea is shown in fragments. |
| 7 | **Visual language and motion are minimal by construction.** The only animation dependency is `tw-animate-css`; four font families load (Sora, Inter, Source Serif 4, JetBrains Mono); the design principle is "a desk, not a chatbot" and the voice is deliberately quiet. There is no streaming choreography, no shared-element transition, no thinking state, no motion library. (Inferred from code; not seen on screen.) | `package.json`, `design-system.md` principle 1 | High. The owner called the design "way worst" and asked for animation. |
| 8 | **Background work does not exist.** There is no Web Worker, no SharedWorker and no job runner (`grep` finds only the PWA service worker registration). Pack builds run in the page (`builder/BuildProgress.tsx`); leaving the route is the user's problem. The offline queue replays cloud tasks, but nothing schedules a batch. | `rg "new Worker"` returns nothing | High for the owner's syllabus scenario; medium otherwise. |
| 9 | **Retrieval stops at the pack.** BM25 plus device rerank (PR #61) is good, but it searches one pack's concepts. There is no library, no sources as first-class items, no passages with citations that link back to a source. The "Research" page cites the web, but results are not searchable later with the rest. | `study/packSearch.ts`, `kernel/search.ts` | High. "Library-wide ask with citations" is a core ask. |
| 10 | **The extension is an island.** It handles a selection only (no page content, no side-panel chat over a page), it has no sign-in, so "Save to library" writes to `chrome.storage.local` and tells the user to copy a note across. App Check cannot work in an extension (reCAPTCHA Enterprise is blocked by Manifest V3; [spikes.md](../validation/spikes.md) S3), so in production its cloud path fails. | `apps/extension/README.md`, spikes S3 | Medium-high. It is the most demo-able feature and it is the least connected. |
| 11 | **On-device speed is a design problem the UI does not hide.** On the dev PC a warm first word takes about 3.8 s, and Chrome picked a CPU build ([spikes.md](../validation/spikes.md) S0). Many tasks are routed device-first. A learner on such a machine waits on every hint, with a plain spinner. | `kernel/policy.ts` profiles; spikes S0 | Medium-high. A judge on an ordinary laptop sees a slow app. |
| 12 | **Size and surface area.** 36,000 lines in the app and about 45 routes for a first-time experience that should be five screens. Many tested, careful features (ink, dictation, teach-back, concept map, listen, tests, live rooms) are each reachable only if you already know they exist. | `wc` above | Medium. It makes a redesign expensive and makes the product hard to explain in 3 minutes. |

## Per-area findings

### Information architecture and navigation
- Navigation is a role-dependent dock (`buildDock`), 6 to 11 items, with a phone bar of 4 and a More sheet. It lists *apps* (Snap, Notes, Planner), not *intentions* (ask, add, study).
- Context is hidden behind a workspace. Packs live in a workspace; the builder path uses `personalId`, so even "add my notes" is routed through a hidden second workspace (`doing.push({ id: "add-notes", to: /w/${personalId}/builder/new })`).
- Pack pages nest Learn, Practice, Cards, Map, Listen as sub-routes, so each feature needs a pack context. There is no cross-pack view of what to do next other than Today.
- Dead ends: Research is routed (`/w/:wid/research`) but belongs to no dock, so it is reachable only from the palette or a link. Dev routes (`dev/kernel`, `dev/pack-builder`) share the palette with product commands.

### Visual design and motion
- One quiet design language with four font families, designed for accessibility audits (three contrast-checked themes, good) but not for a first impression. Accessibility work is a strength to keep.
- No hero moment. Nothing animates when AI works: no streaming reveal, no thinking indicator, no animated route between device and cloud.
- Density is high and text-first (`Page`, `PageHead`, `Empty`, cards of caption text). Nothing is large, nothing is illustrated, nothing moves.

### Discoverability of existing AI features
| Feature | Where it lives | How a new user finds it |
|---|---|---|
| Ask the pack | `pack/AskPanel` inside Learn | Open a pack, open Learn, find the panel |
| Research with citations | `/research` | Palette only |
| Study coach (agent tools) | `components/study/StudyCoach` | Inside a study screen |
| Teach-back, concept map, Listen | Pack sub-routes | Pack home tabs |
| Snap & Solve | Dock | Visible (the one well-placed feature) |
| Dictation, ink | Inside answer fields | Only when answering |
| Command palette with voice | `shell/CommandPalette` | Keyboard shortcut |
| Hybrid Lab, Kernel lab | Dev routes | Not for users |

### Flows
- **First run:** sign in, land on empty Today, optionally the 575-line onboarding (`Onboarding.tsx`: device, goal, etc.), open the one sample. No path ends with an impressive AI moment in 60 seconds.
- **Add content:** pick workspace, open builder, choose one source type, wait for a build in a page, review in a 7-route review editor, publish a version, find it in the Library. Powerful for a teacher; wrong for a student pasting a syllabus.
- **Study:** pack, concept, Learn, Practice. Good internals (hint ladders, rubric grading on device, teach-back) behind a pack-shaped path.
- **Teacher:** batches, assignments, tests, insights. Complete and tested, but it needs a workspace, invites and members to be set up before anything shows, so a judge cannot see it without a long set-up.

### Architecture, where it limits the product
Honest assessment of each layer. "Keep" means genuinely good and tested; the redesign should reuse it.

| Layer | Verdict | Reason |
|---|---|---|
| `packages/kernel` policy, router, limits, rate limit, structured-output validation with escalation, trace | **Keep and extend** | One call path, a per-task profile table (`TASK_PROFILES`), traces, escalation rules, 1,900 lines of tests. This is the strongest part of the product and the thing the judges score. It needs new task kinds, a job interface and a worker-aware environment (see [architecture.md](architecture.md)). |
| `kernel/search.ts` + `rerank.ts` (BM25 + device rerank) | **Keep, generalise** | Right design for "no embeddings". It is wired to pack concepts only; it must index any passage. |
| `packages/learner-model` (event-sourced, local-first, merge) | **Keep unchanged** | Property-tested merge and replay; nothing in the redesign needs it to change. Re-using it is the cheapest correct choice. |
| `packages/pack-builder` (outline, section, assemble, subject profiles) | **Keep, wrap** | The outline/section pipeline maps directly onto "course unit → pack". It needs a job-shaped entry point, not a rewrite. |
| `packages/schema` | **Extend** | Packs, events, roles are fine. Add Course, Source, Passage, Job, Thread. |
| `firestore.rules` + `tests/rules` | **Keep, extend** | Rules are the auth layer on Spark and are emulator-tested. Add owner-only course/source collections; do not rewrite. |
| `apps/web` page layer, shell, dock, onboarding, workspace UI | **Replace** | Organised around the wrong concepts; a rebuild is cheaper than a reshape. Keep small primitives (`components/ui`, `Markdown`, `Diagram`, a11y hooks) and port screens one by one. |
| `workspace/*` (plan, policy, members, usage by user) | **Demote** | Keep the data model and rules for the Classroom feature; remove from the main IA. A learner never sees a workspace. |
| `apps/extension` | **Extend** | The side-panel + Kernel reuse is sound; it needs page content, inbox hand-off and an honest cloud story (spikes S3). |
| Sync (`sync/*`) | **Keep** | Transport and controller are tested; it will carry courses and sources as new record types. |
| Missing: jobs, course model, source/passage store, web import, worker host | **Build** | These are the product's new centre. |

Things that do not work as intended or are fragile on the real model (from the validation log, not guessed):
- On-device latency on a normal machine is several seconds to first word; the app needs designed waiting (stream skeletons, optimistic outline, cloud fast path for interactive work when the device is slow, which `deviceSpeed.ts` already measures).
- The Prompt API is not available in dedicated Web Workers ([architecture.md](architecture.md), "Workers"), so "run it in a worker" cannot mean what the owner may expect for on-device model calls.
- App Check does not work in an extension build, so any cloud call from the extension must be handed to the web app (spikes S3).

## What is already good and should survive
- The Kernel idea, with its trace, is the product's best argument. It becomes the visible centre of the UI instead of a drawer.
- The study internals: hint ladders that never leak the answer, rubric grading on device, teach-back, spaced repetition.
- Accessibility discipline (focus management, live regions, contrast-checked tokens, keyboard paths). Keep the rules; re-apply them to the new components.
- The test culture: property tests for merge, fake model adapters, emulator rules tests. The rebuild must keep the gate.

## Recommendation
Rebuild the experience layer (new app directory, new IA, new design system, new flows) on top of the existing engine packages, extended where listed. Do not rewrite the Kernel, learner model, pack pipeline, rules or sync. The plan in [build-plan.md](build-plan.md) follows that split.
