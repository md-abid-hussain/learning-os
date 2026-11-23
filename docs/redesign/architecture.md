# Architecture for the rebuild

**Date:** 2026-11-23 · **Status:** proposal for owner decision
**Related:** [review.md](review.md) · [product-spec.md](product-spec.md) · [design-direction.md](design-direction.md) (visual-block catalogue) · [build-plan.md](build-plan.md) · existing [system design](../architecture/system-design.md) and [ADRs](../architecture/adr/)

Hard constraints, unchanged: every AI call goes through the Kernel on **Firebase AI Logic** (Gemma 4 on the device, Gemini in the cloud); Spark plan, no server, client only; Firestore rules are the only authorisation; App Check on; no embeddings and no in-browser model outside Firebase AI Logic without organiser approval.

## 1. Shape of the rebuild

```
apps/app/                 NEW  the product (Vite, React 19, Tailwind 4, shadcn, motion)
apps/extension/           EXTEND  page capture, inbox, deep link to the app
apps/web/                 KEEP RUNNING until apps/app replaces it, then delete
packages/schema           EXTEND  course, source, passage, thread, visual blocks, job
packages/kernel           EXTEND  new task kinds, worker-aware env, context planner
packages/learner-model    KEEP    unchanged (event-sourced, tested merge)
packages/pack-builder     KEEP + WRAP  job-shaped entry points, unit-level builds
packages/jobs             NEW  persistent queue, leader election, pools, progress
packages/retrieval        NEW  the one retrieval interface (§6)
packages/visuals          NEW  visual-block renderers and validators (§8)
packages/workers          NEW  the CPU worker (parse, chunk, index, layout, run code)
```

What is reused and why is argued in [review.md](review.md): the Kernel, learner model, pack pipeline, rules and sync are good; the page layer, shell, workspace UI and onboarding are replaced. `apps/app` imports packages only through their public entry points. `apps/web` keeps building (CI stays green) and is deleted last.

### Layers inside `apps/app`

```
routes/        Home, Library, Study, Classroom, Tutor, Settings  (thin; no logic)
features/      course, source, tutor, study, classroom, voice, route-control, jobs-tray
  each feature: ui/  state/ (zustand or React context + Dexie live queries)  api/ (calls packages only)
components/    ui (shadcn), fx (React Bits and Aceternity copies, wrapped), visuals
kernel/        the one Kernel instance, adapter for Firebase AI Logic, useKernelRun()
data/          Dexie schema, Firestore transport (reuses sync/), repositories
```

Rules: a screen never calls Firebase AI Logic directly (lint rule on imports); a feature never imports another feature's `state/` (only its public hooks); effects and animation libraries are used only through `components/fx` wrappers.

## 2. Kernel: task kinds and routing

### 2.1 Existing and kept
`explain`, `hint`, `grade`, `grade.ink`, `quiz`, `plan`, `classify`, `rerank`, `cleanup`, `teachback`, `pack.quick`, `audio.script`, `transcribe`, `speak`, `solve`, `chat`, `research`, `agent`, `pack.outline`, `pack.section`, `pack.diagram`, `pack.verify` ([policy.ts](../../packages/kernel/src/policy.ts)). Each already has a profile with start target, device token budget and escalation reasons. The new work is additive.

### 2.2 New task kinds

| Kind | Starts on | Moves to the cloud when | Notes |
|---|---|---|---|
| `intent` | device (alias of `classify`, rules first) | model unavailable → rules only | omnibar routing, ≤16 output tokens |
| `syllabus.parse` | device if ≤ ~3K input tokens, else cloud | invalid JSON after one repair, PDF or photo input, long input | structured output → `Course` draft |
| `course.roadmap` | cloud | device may do ≤ 12 nodes | emits a `flow` visual block; layout is computed in code |
| `web.search` | cloud only | n/a | `googleSearch` grounding tool; sources and `groundingSupports` returned |
| `web.fetch` | cloud only | n/a | `urlContext` tool; one or more URLs |
| `source.digest` | device, chunkable | very large source | 3-line digest + key terms + suggested units |
| `tutor.turn` | device | prompt over the device budget; Web on; thread long; image large; mode needs whole-course context | the chat turn; see §7 |
| `tutor.summarize` | device, background | never needed | rolling history summary |
| `tutor.live` | cloud only | n/a | Live API voice session |
| `visual.block` | device for small blocks, else cloud | block over its size class (§8.4) or needs verified maths | returns a visual block, schema-constrained |
| `cards.make` | device | long source | flashcards from any text, answer or passage |
| `audio.overview` | cloud | n/a | two-voice script then `speak` (multi-speaker TTS); device may draft short scripts |
| `suggest` | device, background | none (skipped if the device is not ready) | home suggestions |
| `code.explain` | device | long program | line-by-line explanation of a code block |

Additions to the Kernel types:
- `CloudNeed`: add `"grounding"`, `"url-context"`, `"live"`, `"whole-context"`.
- `TaskSpec`: add optional `scope?: { tokens: number; kind: "passages" | "whole" }` and `mode?: "guide" | "explain" | "quiz" | "check"` (labels only; routing stays in the profile).
- `Env`: add `context: "window" | "worker" | "extension"` (see §3.2), and `routePref: "auto" | "device" | "cloud"` from the Route sheet (the existing `starts` override stays for per-task changes).
- `Trace`: add `context` and `scope` (which passages were sent), so the UI can show "used 6 passages from Operating Systems".
- **Context planner** (new, pure, tested): `planContext(task, env, scopeStats) → { shape: "retrieve" | "whole", target, why }`. For `tutor.turn` it picks between *retrieve* (device: BM25, rerank, top 6 passages) and *whole* (cloud: whole course or pinned sources in the prompt, no retrieval) using token counts, mode, Web switch and device speed. It is the single place this decision is made, and its reason feeds the route chip.

### 2.3 Speed policy (answering the review's finding on latency)
The existing `deviceSpeed` measurement stays. Added rules: **interactive** tutor turns start on the device only when speed is `fast`, or when the user chose "Prefer this device"; on `slow` devices they start in the cloud with reason `device-too-slow` and the Route sheet offers "Use this device anyway". Background tasks (`suggest`, `source.digest`, `tutor.summarize`, `cards.make`) always prefer the device, because waiting does not hurt. Every device stream shows the first token as soon as it arrives and a skeleton until then.

## 3. Background work

### 3.1 Jobs runtime (`packages/jobs`)
- **Job:** `{ id, kind, params, state: queued | running | paused | done | failed | cancelled, progress {done,total,label}, where: "device" | "cloud" | "auto", attempts, error?, result?, parentId?, createdAt }`, stored in IndexedDB (Dexie). Jobs are local; the *result* (a unit's pack, a source) is what syncs. A course document carries each unit's `status`, so another device shows progress read-only.
- **Runner:** one **leader tab** at a time, chosen with the Web Locks API (`navigator.locks.request("los-runner", { mode: "exclusive" }, ...)`). The leader pulls queued jobs and runs them through the Kernel with two pools: **device pool = 1** (the model serialises anyway) and **cloud pool = 3**, with backoff that honours the existing rate limiter and the advisory daily allowance. Other tabs only render. If the leader tab closes, another tab (or the next visit) takes the lock and resumes from IndexedDB; a job that was running restarts from its last completed step (every job is split into idempotent steps, e.g. one unit, one section).
- **Progress and notifications:** a `BroadcastChannel("los-jobs")` carries state to every tab and to the jobs tray; completion raises an in-app toast, a tab-title badge and, if the user allowed them, a browser `Notification`. Pause, cancel and retry are first-class.
- **Planner step:** a build plan (which unit, device or cloud) is made once from the user's choice (Cloud, This device, Smart mix) and the Kernel's own routing, then each unit becomes a child job.
- **Honest limit:** on Spark there is no server, so work runs only while at least one Learning OS tab or the installed app window is open. The tray says so ("Paused, continues when you reopen"), the product never claims otherwise, and the build flow offers "Keep this window open until it finishes" with an estimate. An installed PWA window can be left open and minimised, which is the practical background mode.

### 3.2 Workers: what runs where, stated plainly
- **Prompt API in workers: not available.** The Prompt API specification says it is currently not available in standard web-platform workers, because of the difficulty of establishing a responsible document for permission-policy checks in a worker; a 2026 developer write-up reports `LanguageModel` is absent inside Web Workers in current Chrome and works around it by calling the main thread over messages ([Prompt API repository](https://docsearch.algolia.com/mcp/docs/repo/webmachinelearning/prompt-api), [write-up](https://itnext.io/building-a-langchain-style-ai-agent-in-the-browser-using-chromes-prompt-api-and-web-workers-6dc1d751ec9e)). A Chromium change titled "Prompt API: support shared workers and service workers" exists but I could not confirm that it shipped on the web, and it conflicts with the specification's statement, so treat it as unverified ([change](https://chromium.googlesource.com/chromium/src/+/3cb40d600d88c06db7a5e0cb6c1e7841ce52cb99)). The `modern-web-guidance` guide for the Prompt API was gated behind an opt-in this session could not grant, so this rests on those sources and not on the guide. Firebase AI Logic's hybrid mode calls the Prompt API from the page, so it inherits the same limit.
- **Consequence:** the **device model is called only from a window context** (the leader tab). The "browser worker" the brief asks for is therefore two things:
  1. **The runner in the leader tab (window)** does all on-device model calls, off the UI's critical path by scheduling, streaming and yielding; and it also makes cloud calls (network-bound, no benefit from a worker; App Check's reCAPTCHA provider needs the window).
  2. **A dedicated Web Worker (`packages/workers`)** does everything that is not a model call: PDF text extraction (pdfjs), HTML cleaning, chunking, BM25 index build and query, graph layout (dagre), large JSON validation, and sandboxed code runs (Pyodide). This keeps the UI at 60 fps while a 200-page PDF is parsed and a 5,000-passage index is built.
- **No SharedWorker** (it is not available on Chrome for Android, and the leader lock gives the same single-owner behaviour). **No service-worker model calls.**
- **A spike (half a day, first in the jobs package) must test on a real Chrome 158 profile:** whether `LanguageModel` exists in a dedicated worker, a shared worker and the extension service worker. If it exists in any of them, `Env.context` already lets the Kernel run there and the runner can move; nothing else changes. Until then, the plan above is the plan.

### 3.3 Cloud jobs and the quota
Cloud jobs use the same runner (a cloud-only job simply never waits for the device pool). The planner estimates calls before starting and shows it; at the advisory limit jobs pause with a clear message and "Run on this device" or "Wait until reset". The allowance and its reset time come from the existing usage counters and Remote Config.

## 4. Data model

Goal: keep the tested rules and sync, add as little as possible, and make a solo learner never see a workspace.

```
users/{uid}                              (existing) profile, prefs, routePref, defaultWorkspaceId
users/{uid}/threads/{tid}                NEW  tutor thread: courseId?, mode, scope, summary, updatedAt   (owner only)
users/{uid}/threads/{tid}/messages/{m}   NEW  role, text, blocks[], citations[], traceLite, createdAt
users/{uid}/events|state|notes|usage     (existing)
workspaces/{wid}                         (existing) Personal is created invisibly; a class is a Group
workspaces/{wid}/courses/{cid}           NEW  title, term, units[] (inline), examDates, roadmap (flow block), buildPrefs
workspaces/{wid}/sources/{sid}           EXTEND  adds kind (file|url|search|capture|note|syllabus), url?, digest, grounding?, passageCount
workspaces/{wid}/sources/{sid}/chunks/{n} NEW  passage text, ≤ 900 KB per document (same pattern as packs)
workspaces/{wid}/packs/...               (existing) unit packs; Pack gets courseId and unitId
```

- **Where a learner's courses live:** in their Personal workspace (`wid` hidden), so the existing rules (`members/{uid}` role lookups) apply unchanged. "Share as a class" creates a Group workspace and copies the course reference and packs, using the existing invite and share mechanisms.
- **Local first:** IndexedDB (Dexie) holds courses, sources, passages, threads and jobs; sync uploads courses, sources and threads for signed-in users (the existing controller and transport carry the new record types). Guests stay local until they create an account (unchanged).
- **Passages** (`{ id, sourceId, ord, text, anchor?, tokens }`, about 120 to 200 words each, stable ids derived from source id and content hash) are stored in `chunks` and indexed locally.
- **Schema (Zod, `packages/schema`):**
  - `Course { id, title, term?, units: Unit[], exams: {unitIds, date}[], roadmap?: VisualBlock, buildPrefs: { where: "cloud"|"device"|"mix", auto: boolean, enrichWithWeb: boolean }, createdFromSourceId? }`
  - `Unit { id, title, order, weeks?, topics: {id,title}[], packId?, status: "outline"|"queued"|"building"|"ready"|"failed", weight? }`
  - `Source`, `Passage`, `Thread`, `Message { id, role, text, blocks: VisualBlock[], citations: Citation[], trace: TraceLite }`, `Citation { passageId, sourceId, quote, webUrl? }`
  - `VisualBlock` (§8) and `Job` (§3.1, local only).
  - Pack stays as is, with two optional fields.

### 4.1 Rules changes
- `workspaces/{wid}/courses/{cid}`: read by members; create, update, delete by owner or teacher; validate `units.size() <= 60`, string lengths, `status` enum.
- `workspaces/{wid}/sources/{sid}/chunks/{n}`: same read rule as the parent source; write by the source's creator; size ≤ 900 KB; `n` bounded.
- `users/{uid}/threads/**`: owner only, never readable by teachers (same posture as notes: [claim notes-private](../../PLAN.md)); message count and size limits.
- A source created in a Personal workspace is visible only to its owner; in a Group workspace, to members (teacher content). No rule reads another user's threads.
- Every rule change gets an emulator test that fails without it ([CLAUDE.md](../../CLAUDE.md)); the rules auditor runs once on the final rules.

## 5. Course, unit and pack model

```
Course ── Unit ── Pack (versioned, immutable) ── Concepts ── Questions
   │         └── Sources (the passages the pack was built from)
   └── Roadmap (flow block: units and prerequisites)
```
- A **Course** is created from a syllabus (§9), from a topic ("Teach me TCP congestion control"), or by hand.
- A **Unit** builds into one **Pack** through the existing outline→section→assemble pipeline, wrapped as a job. Concept and question ids stay stable across versions, so mastery carries over.
- **Roadmap:** the model returns units and prerequisites (a small graph); the app lays it out with dagre and renders it with React Flow (§8). Edges are validated: no cycles, ids exist, ≤ 60 nodes. Clicking a node opens the unit; node colour shows mastery.
- **Study queue** (existing `buildToday`) takes course exam dates and unit weights as inputs and orders units by urgency and weakness.

## 6. Retrieval: one interface, three implementations, one slot

```ts
interface Retriever {
  index(passages: Passage[]): Promise<void>;      // incremental
  remove(ids: string[]): Promise<void>;
  search(q: string, opts: { scope: Scope; k: number; signal?: AbortSignal }): Promise<Hit[]>;
}
```
| Implementation | Where | Used by |
|---|---|---|
| `Bm25Retriever` | CPU worker; reuses `kernel/search.ts` (`Bm25Index`) | candidate generation for everything |
| `Bm25RerankRetriever` | worker for BM25, then the Kernel `rerank` task (device first, `invalid-output` escalates) | device tutor turns, library ask, page ask |
| `WholeContextRetriever` | none (no ranking): returns all passages of the scope up to a token cap | cloud tutor turns: Gemini long context takes the whole course, so retrieval can be skipped |
| `EmbeddingRetriever` (slot, **off**) | would run in the CPU worker (WebGPU) | reserved |

- **Embeddings, stated clearly:** Firebase AI Logic has no embedding API and Chrome exposes none to pages. An in-browser embedding model (for example EmbeddingGemma through WebGPU in a worker) would be AI outside Firebase AI Logic and **needs the organisers' approval**, so it is not built. The interface above lets it be added later as a fourth implementation, fused with BM25 by reciprocal-rank fusion, behind a remote flag `retrieval.embeddings`, without changing any screen.
- The context planner (§2.2) picks the implementation per request from the scope's token count and the route; the choice and the passages used are in the trace.
- **Citations are verified:** the prompt gives each passage an id; the answer must reference ids; the app drops any citation whose id was not sent and marks the answer "partly unverified" if the claim count and citation count disagree. For web answers, citations come from `groundingSupports`, never from model text.

## 7. Tutor chat (state and turns)

**Thread state.** `Thread { id, courseId|null, mode, scope: { course: true, sourceIds: string[], web: boolean }, summary, messages }`. History for a device turn = `summary` (rolling, written by `tutor.summarize` on the device in the background when the thread exceeds ~1,500 tokens) + the last two turns. History for a cloud turn = the full thread up to a cap.

**Turn pipeline** (the function behind every message):
1. `planContext` → shape and target.
2. Retrieve (device shape) or load the whole scope (cloud shape).
3. Build the prompt from the mode's instructions (Guide asks back and never gives the final answer first; Quiz picks weak concepts from the learner model; Check marks steps against the rubric), history, passages and the **visual-block instructions** (§8).
4. Stream through the Kernel; the UI renders text as it arrives; blocks render when complete and valid.
5. Verify citations (§6), write learner-model events (answered, hint used, taught back), save the message and the trace.

**Device budget.** About 6K input tokens: system and mode 600, summary 500, last turns 800, passages 6 × 250, the question and block instructions 600, leaving room for output. If the packed prompt would exceed the budget the planner drops passages, then summary detail, then moves to the cloud (`too-large-for-device`).

**Web tool.** The Web switch adds the `googleSearch` tool (cloud). The result shows sources and the required Search suggestions; the answer text is stored with `groundingSupports` for citation chips. Because tools and a response schema cannot share one call, a turn that needs both (web research plus a visual block) is two calls: grounded answer first, then `visual.block` over that answer.

**Voice.** `tutor.live` uses Firebase AI Logic's Live API: the installed SDK (firebase 13.4.0) exports `getLiveGenerativeModel`, `LiveSession` and `startAudioConversation`, so a spoken tutor is supported on the web SDK. Unverified from this session: which Live model names are enabled for the project, Spark-plan limits, App Check on the Live connection, and the hosted origin's microphone permission. The voice work package starts with a one-hour spike; the fallback is record → `transcribe` (cloud) → `tutor.turn` → `speak`.

## 8. Visual blocks: render AI output safely

The model emits **data**, never code. The app validates it against a schema and renders it with its own components. Full catalogue and JSON schema: [design-direction.md §11](design-direction.md#11-visual-block-catalogue-and-schema). Principles:
1. **One envelope:** `{ "v": 1, "blocks": [ { "type": ..., ... } ] }`, a Zod discriminated union in `packages/schema`; the same schema generates the JSON schema passed to the model as `responseSchema` (cloud) or `responseConstraint` (device), so the model is constrained, and the app validates anyway.
2. **No script, no HTML, no URLs from the model** inside blocks (links only through `citations`, validated). Text fields are plain text or restricted inline markdown, sanitised.
3. **Caps:** per block (nodes, points, rows, characters), per message (≤ 12 blocks, ≤ 60 KB); over-cap blocks are rejected with a visible "couldn't draw this" card and the text answer still shows.
4. **Repair then fall back:** invalid block → one repair attempt through the existing structured-output repair → on failure the text answer stands alone. A visual never blocks an answer.
5. **User-initiated execution only:** a `code` block can be run only when the user presses Run. JavaScript runs in a sandboxed iframe (`sandbox="allow-scripts"`, no same-origin, a CSP with no network, a time limit); Python runs in Pyodide inside the CPU worker, terminated on timeout. Model output is never executed automatically.
6. **Device or cloud by size class** (table in the design direction): Gemma 4 produces small blocks (≤ 12-node flows, ≤ 30-point charts, math, steps, tables, small code); the cloud produces large ones (semester roadmaps, many-node graphs, plots needing checked maths, runnable programs, simulations).
7. **Verified in code where possible:** a `plot` expression is parsed by a safe maths parser and sampled over its domain before drawing (non-finite results reject the block); numeric claims use the existing `codeChecks` path; flows are checked for cycles and dangling edges. This is the "checked in code" line the product already has.
8. **Renderers are lazy chunks:** `visuals/flow` (React Flow + dagre), `visuals/chart`, `visuals/math` (KaTeX), `visuals/plot` (Mafs), `visuals/code` (Shiki), `visuals/mermaid`, so the first screen pays for none of them.

## 9. Syllabus to course (architecture view)

```
paste / PDF / photo / voice
  → [window] intent (rules → device classify)
  → [worker] extract text (pdfjs) and normalise
  → job course.outline:
       [device|cloud] syllabus.parse → Course draft (validated)
       [cloud|device] course.roadmap → flow block (+ dagre layout in worker)
  → UI review/edit (user)
  → planner → one child job per unit:
       [cloud] pack.outline → pack.section × N → assemble   (or [device] pack.quick)
       optional [cloud] web.search + web.fetch to enrich    (user switch)
       [worker] chunk + BM25 index of the new passages
  → course.units[i].status = ready  → notification
```
Failure handling: each step is idempotent and retried with backoff; a failed unit does not stop the others; the tray shows the reason and a retry button; the outline is saved after review so a reload never loses it.

## 10. Extension ↔ app

- **Page capture:** manifest adds `scripting` and keeps `activeTab`; no host permissions and no always-on content script. On the user's click the service worker injects an extractor (readability-style main-content extraction, headings, selection) into the active tab and returns `{ url, title, text, headings }`.
- **Panel:** chunking, BM25 and the Kernel run in the side panel (a window context, so on-device works). "Ask about this page" follows §6/§7 with page passages as the scope.
- **Hand-off without a server:** captured pages go to an **inbox** in `chrome.storage.local`. The app origin is listed in `externally_connectable.matches`; the app calls `chrome.runtime.sendMessage(EXTENSION_ID, { type: "inbox.list" | "inbox.get" | "inbox.ack" })` to pull items, and the extension's "Open in Learning OS" deep-links to `/capture/<id>`, which pulls that one item. The extension id is pinned with a manifest `key`, so the app can address it. Nothing is pushed from the extension to the network.
- **Cloud for extension work happens in the app** (App Check cannot run in an extension, [spikes.md](../validation/spikes.md) S3): the panel's cloud button becomes "Continue in the app", carrying the capture id.
- **Sign-in in the extension** stays out of scope for the deadline (it needs an OAuth client the owner creates, S3); the inbox design removes the need.

## 11. Firebase usage map (what the judges look for)

| Feature | Firebase AI Logic capability |
|---|---|
| Omnibar intent, hints, cards, summaries, small visual blocks, tutor short turns | On-device Gemma 4 (hybrid mode, `PREFER_ON_DEVICE`), structured output via `responseConstraint` |
| Syllabus from PDF or photo, whole-course tutor turns, roadmaps, large blocks | Cloud Gemini, long context, multimodal, structured output |
| Web research and tutor Web switch | Google Search grounding |
| Import from URL | URL context |
| Audio overview | Multi-speaker TTS |
| Voice tutor | Live API |
| Dictation | Cloud audio input, device clean-up |
| Quality checks | Code execution (existing `pack.verify`) |
| Prompts and model names | Remote Config |
| Protection | App Check |

## 12. Risks and what the plan does about them

| Risk | Mitigation |
|---|---|
| Rebuild takes more than 5 days | Contracts first (day 1), parallel packages with fixed boundaries, a cut list in [build-plan.md](build-plan.md); `apps/web` stays runnable as a fallback until the last day |
| On-device model slow or absent on judges' machines | Speed policy (§2.3), cloud as the default path on `slow`, every device feature degrades to the cloud, and the demo is rehearsed on the cloud path |
| Prompt API unavailable in workers | Designed around it (§3.2); spike confirms |
| Gemma 4 produces invalid JSON for blocks | Schema-constrained output, repair, fallback to text; size classes keep device blocks small |
| Free-plan quotas | Advisory allowance, pre-flight estimates, pause not fail |
| Library licences (React Bits, Aceternity) | Per-component check and a third-party disclosure list ([design-direction.md](design-direction.md)) |
| Paid-model quota window (about Nov 20 to 24) | Seed the demo course and its packs now, with the paid models, before the window closes |
