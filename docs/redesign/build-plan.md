# Build plan: from-scratch rebuild in `apps/app`

**Date:** 2026-11-24 · **Status:** proposal for owner decision
**Related:** [product-spec.md](product-spec.md) · [architecture.md](architecture.md) · [design-direction.md](design-direction.md) · [review.md](review.md)
**Mockups (Design artifact, private until shared from its Share menu):** https://claude.ai/artifact/UJhPThTZLQ7mow2GsHYbgv

## 1. Rules of the rebuild

- New app in `apps/app`; new packages `jobs`, `retrieval`, `visuals`, `workers`; `apps/web` stays runnable and deployable until the cutover, then is deleted. Reused packages (kernel, learner-model, pack-builder, schema, rules, sync) are extended, not rewritten ([review.md](review.md)).
- **Contracts first.** Package P0a lands the types every other package codes against (schema, kernel task kinds, jobs and retrieval interfaces, visual-block union) plus fake adapters, so work packages never wait on each other's implementations.
- One session per package, each PR under about 1,500 changed lines (lockfile and generated files excluded). Merge `origin/main` before the gate. The gate and review rules in [CLAUDE.md](../../CLAUDE.md) apply unchanged (a review is required only for rules, schema, sync, Kernel routing and grading code).
- Packages own paths (§3). Touching another package's path is a stop, except for small additive changes to shared contracts, called out in the PR.
- Every screen is built to the boards at **1440 × 900** and **390 × 844** and checked at 1366 × 768, 1280 × 800, 1920 × 1080 and 768 × 1024 ([design-direction.md §10](design-direction.md#10-definition-of-done-for-any-screen)).
- Every AI call goes through the Kernel; tests use the fake adapter; each PR says what ran against a real model.

## 2. Schedule

Freeze is Nov 27 in the claims; the coordinator's target for the rebuild is Nov 28. This plan lands packages by **Nov 27 evening** and uses Nov 28 for integration, so the freeze claim does not move unless the owner chooses (Decision 6).

| When (IST) | Wave | Packages |
|---|---|---|
| Nov 24, now | **0** | **P13a** seed content (uses the paid models before the quota window closes, about Nov 24), **P0a** contracts, **P0b** app scaffold and design system, **P1-spike** workers and Prompt API check |
| Nov 24 night | gate | P0a and P0b merged. Go on the shared contracts |
| Nov 25 to 26 | **1** | P1, P2, P4, P5a, P7a, P7b, P8, P12 |
| Nov 26 night | **checkpoint** | Demo path works end to end (§5). If not: apply cut list items 1 to 4 immediately |
| Nov 26 to 27 | **2** | P3, P6, P9a, P10, P11, P5b, P9b |
| Nov 27 evening | freeze | all feature PRs merged |
| Nov 28 | **3** | P14 integration, accessibility, performance, cutover, Lab numbers, demo script |
| Nov 29 to 30 | | Video, README, Devpost, bug bash (unchanged from [PLAN.md](../../PLAN.md)) |

## 3. Work packages

Size: S under 600 lines, M 600 to 1,100, L 1,100 to 1,500. "Depends on" lists merged packages needed to finish; every package can start from the P0a contracts and fakes.

| ID | Package | Owns (paths) | Depends on | Size | Done when |
|---|---|---|---|---|---|
| **P0a** | **Contracts** | `packages/schema` (Course, Unit, Source, Passage, Thread, Message, Citation, Job, VisualEnvelope and block union with validators), `packages/kernel` (new task kinds, `CloudNeed`, `Env.context`, `routePref`, `planContext`), interfaces in `packages/jobs` and `packages/retrieval` with in-memory fakes | none | L | Types and fakes exported; schema tests incl. property tests for block validation (caps, cycles, bad exprs); `planContext` tests; rules unchanged; gate green |
| **P0b** | **App scaffold and design system** | `apps/app` (Vite, React 19, Tailwind 4, shadcn, `motion`), tokens and three fonts, shell (rail, top bar, phone bar), route stubs, `components/fx` wrappers and `useMotion`, Dexie data layer skeleton, guest sign-in reuse, `.mcp.json` with the shadcn MCP and the `@react-bits` and `@aceternity` registries, `ui-kit` skill, CI job | none | L | `pnpm --filter @learning-os/app dev` shows the shell at 1440 and 390; Motion setting works; contrast test on tokens; fx components install through the MCP; reduced motion verified |
| **P1** | **Jobs runtime and CPU worker** | `packages/jobs`, `packages/workers` (pdf text, HTML clean, chunking, BM25 build/query, dagre layout) | P0a | L | Leader lock, pools, retry/backoff, pause/cancel/resume from IndexedDB, BroadcastChannel progress; worker tests; **spike result written to `docs/validation/spikes.md`** (Prompt API in dedicated, shared and extension service workers) |
| **P2** | **Home and omnibar** | `apps/app/src/features/home`, `features/omnibar` | P0b, P0a (fake Kernel) | L | Omnibar with rules-first intent routing and device classify; intent preview card; Now, Running, Suggested; seeded sample course on first run; voice button wired to P9a's component; screens match boards 1 and 10 |
| **P4** | **Library, retrieval, web import** | `packages/retrieval` impls, `apps/app/src/features/library`, `features/import` | P0a, P1 (worker interface) | L | Sources list; add file/link/note; passages and BM25 index; library ask with rerank; `web.search` (grounding) and `web.fetch` (URL context) flows with citations and the Search suggestions entry point; offline queue; two-step structure call |
| **P5a** | **Visual blocks, core** | `packages/visuals` (flow with dagre and React Flow, chart, math, table, steps, callout, cards, quiz renderers) | P0a | L | Each block renders from fixtures, keyboard-accessible, reduced motion; invalid blocks render the fallback card; lazy chunks; bundle report |
| **P5b** | **Visual blocks, advanced** | `packages/visuals` (plot, geometry with Mafs, code with Shiki plus sandboxed JS and Pyodide run, mermaid, `sim` whitelist) | P0a, P5a | L | Safe expression parser tested; code runs only on click, time-limited, no network; sims whitelisted |
| **P7a** | **Study: Learn, Cards, Map** | `apps/app/src/features/study/{learn,cards,map}` | P0b, P0a, reused learner-model | L | Pack concepts, explain variants, ask-this sheet, faded worked examples, cards with spaced repetition, map as a `flow` block; events written to the learner model |
| **P7b** | **Study: queue, Practice, Progress** | `features/study/{queue,practice,progress}` | P0b, P0a | L | Today queue from course dates and mastery, Practice with hint ladder and device rubric grading, teach-back, Progress with mastery rings and exam countdown |
| **P8** | **Route control and device/cloud sheet** | `apps/app/src/features/route` | P0b, P0a | M | Top-bar control with beam animation and all states; sheet with last call, preference, device setup and speed, allowance, trace list with "Run the other way"; chip component used by every result |
| **P12** | **Data, sync and rules** | `firestore.rules`, `tests/rules`, `apps/app/src/data`, sync record types | P0a | M | Rules for courses, source chunks, threads with emulator tests that fail without them; sync of new record types; rules auditor once on the final rules |
| **P3** | **Syllabus to course** | `features/course` | P0b, P1, P5a, P4 (sources), pack-builder wrappers | L | Paste/PDF/photo → parse (device or cloud) → editable outline and roadmap → build choice → unit jobs → ready notifications; board 2 and 3 match; reload-safe |
| **P6** | **Course tutor** | `features/tutor` | P0b, P4, P5a, P8 | L | Four modes, scope chips, web switch, citations verified, compaction, per-message route chip and "Run the other way", visual blocks and one-tap conversions; board 5 matches |
| **P9a** | **Voice input** | `features/voice` | P0b | S | Mic component (hold or tap, waveform), cloud transcription through the Kernel, device clean-up, used in omnibar, tutor and answers; offline queue |
| **P9b** | **Audio overview and voice tutor** | `features/audio`, tutor "Talk" button | P0b, P6, P9a | M | Two-voice overview from a unit with chapters and offline cache; Live API spike result and the voice tutor if it works, else the record→transcribe→answer→speak fallback |
| **P10** | **Extension v2** | `apps/extension`, `apps/app/src/features/capture` | P0a, P4 | M | Click-to-capture with `activeTab` and `scripting`, passages and BM25 in the panel, ask with citations that jump to the passage, inbox, `externally_connectable` pull, deep link, "Continue in the app" for cloud; board 7 matches; production build contains no debug token |
| **P11** | **Classroom** | `features/classroom` | P0b, P12 | L | Share course as class (invite link and QR), join, assign units, dashboard with heatmap, weak concepts, remedial pack, usage meter; admin page; board 8 matches; tests (build, take, mark) only if time |
| **P13a** | **Seed content (start now)** | `apps/app/public/seed` or `prompts/seed`, uses the existing pack-builder from the old app's lab | none | S | A CS semester (Operating Systems, Database Systems, Computer Networks) built with the paid models: outlines, 2 to 3 full unit packs per course, diagrams, an audio overview script; committed as seed data |
| **P14** | **Integration and cutover** | all, plus hosting config | all | L | End-to-end journeys (below) pass; accessibility pass; performance budget (first load, motion layer ≤ 35 kB gz); real-model notes; cutover to `apps/app` as the hosted app; `apps/web` removed; README, claims and demo script updated |

### File ownership (no overlaps)
`apps/app` is divided by feature folder as above; shared files (`routes`, `shell`, `components/ui`, `components/fx`, `kernel/`) belong to **P0b** until Wave 1 starts, then changes go through small PRs flagged "shared". `packages/schema` and `packages/kernel` are owned by P0a, then by whoever needs an additive change (called out in the PR). `firestore.rules` and `tests/rules` are owned by P12 only.

### Journeys that must pass before cutover (P14)
1. First run: Home with the seeded course, omnibar and route control visible; no empty state.
2. Paste a syllabus → outline and roadmap → build in the cloud → a unit becomes ready with a notification → study it.
3. Ask the course tutor in Guide me and Explain; get a cited, drawn answer; see device and cloud on different messages.
4. Import a URL and a web search; ask across the library with citations.
5. Capture a page in the extension, ask about it on the device, continue in the app.
6. Offline: airplane mode, device tutoring still works, cloud work queues and resumes.
7. Teacher: share a class, a learner joins, the dashboard shows progress.
8. Reduced motion and keyboard-only pass on journeys 1 to 3.

## 4. Cut list, in the order to cut

1. **Classroom depth**: tests and class-wide remedial packs; keep share, join and the dashboard. (P11)
2. **Advanced visuals**: geometry, mermaid and `sim`; keep flow, chart, math, table, steps, code highlight; JS run only. (P5b)
3. **Voice tutor (Live API)**; keep audio overview and the mic. (P9b)
4. **Two-voice audio overview** → the existing single-voice Listen. (P9b)
5. **Extension page-ask** → keep selection-only Explain/Quiz/Save from PR #62 plus the inbox. (P10)
6. **Web search import** → keep URL import. (P4)
7. **Device-side course builds** → cloud only. (P3)
8. **Dark theme, Aurora background, phone polish for secondary screens.**
9. **Concept map as a separate screen** → shown as a `flow` block only.

**Never cut:** omnibar and route control, syllabus to course with cloud build, the tutor with citations, the basic study loop (Learn, Practice, Cards), the seeded course, the device/cloud story on every result.

**Checkpoint rule (Nov 26 night):** if journeys 1 to 3 are not demoable on `apps/app`, stop Wave 2 starts for P11, P9b and P5b, and put the capacity into P3, P6 and P14. If by Nov 28 noon `apps/app` cannot pass journeys 1 to 3, ship `apps/web` with the new tokens and omnibar only (a fallback the old app can take cheaply because it stays live throughout).

## 5. Parallelism, what blocks what

```
P0a ─┬─ P1 ──┬─ P4 ──┬─ P6 ── P9b
     │       │       └─ P10
     ├─ P5a ─┴─ P3        P5b
     ├─ P12 ── P11
P0b ─┴─ P2, P7a, P7b, P8, P9a
P13a (independent, now)            all ── P14
```
Up to eight sessions can run at once in Wave 1 (P1, P2, P4, P5a, P7a, P7b, P8, P12), each in its own worktree and its own paths.

## 6. Claims affected (owner decisions; no claim was changed)

Tracked claims whose meaning the redesign touches. Each needs an owner decision before the wording changes; the claimkeeper tool reads the main checkout, so this PR changes none.

| Claim | How the redesign touches it | Decision needed |
|---|---|---|
| `cost-scales-with-content` | Syllabus and web-import flows put more cloud work on the user's action (parse, web search) and offer device builds of packs. The core sentence still holds for pack builds, but "the cloud builds each pack once" is no longer the only path | Keep the claim and add "by default", or restate it |
| `workspaces-roles` | A solo learner never sees workspaces; classes are created from a course. The data model keeps Personal, Group, Organisation and four roles, the UI shows them only in Classroom | Keep wording (it describes the data model) or soften to "classes" in public copy |
| `scope-counts` | 16 journeys, 60 features, 7 waves describe the old feature map and build order. The rebuild has its own packages and waves | Update numbers, or retire the claim for the new plan |
| `dates` | Freeze Nov 27 stays in this plan; the coordinator's target for the rebuild is Nov 28 | Confirm Nov 27 feature freeze or move it to Nov 28 |
| `platforms` | Extension becomes a primary surface (page capture, ask about this page) | Reorder wording if the extension is promoted |
| `privacy-stance` and `notes-private` | New data: tutor threads (private, owner-only) and captured pages (device first, cloud only when the user presses it) | Confirm threads are covered by the notes-private promise |
| `spark-no-server` | "Background generation" runs only while the app is open; the UI says so | Confirm the wording stays accurate in public copy |
| `kernel-hybrid`, `on-device-offline`, `models`, `any-subject-level` | Unchanged in meaning (more task kinds go through the Kernel; syllabus flow targets any course) | None |

## 7. Decisions the owner must make

1. **Approve the rebuild split:** new `apps/app` on the existing engine packages (recommended) versus a total engine rewrite (not recommended: the Kernel, learner model, rules and pack pipeline are the tested, judged part).
2. **Product principle:** replace "a desk, not a chatbot" with "one entry, visible routing, AI that does the work" ([product-spec.md §1](product-spec.md#1-what-changes-in-one-paragraph)).
3. **Visual direction:** Ink and Signal (teal = device, indigo = cloud, paper base, Instrument Serif accents) and React Bits plus Aceternity UI as the animation layers; confirm each component's licence before use ([design-direction.md §7](design-direction.md#7-libraries)). Also approve adding the shadcn MCP server to the project's `.mcp.json` in P0b (no community Aceternity MCP).
4. **Retrieval:** stay on BM25 plus Gemma 4 rerank for device and long-context for cloud; ask the organisers whether on-device embeddings in a worker are allowed (the slot exists, off by default).
5. **Background generation wording:** accept "runs while Learning OS is open" as the honest meaning on Spark.
6. **Freeze date:** keep Nov 27 for features with Nov 28 for integration, or move the freeze to Nov 28 (claim `dates`).
7. **Claims above:** a decision per row in §6.
8. **Paid-model window:** approve spending it now on the seed course (P13a) before the window closes.
9. **Live API voice tutor:** approve the spike; cut it if it fails or the quota is unclear.
10. **Extension sign-in** stays out of scope (needs an OAuth client only the owner can create, [spikes.md](../validation/spikes.md) S3); the inbox hand-off replaces it.
