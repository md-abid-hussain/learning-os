# Learning OS: System Design

**Status:** Proposed · **Date:** 2026-11-19 · **Scope:** #BuildHybridAI 2026 submission, designed to grow into a startup product
**Related:** [ADRs](adr/) · [Testing strategy](../testing-strategy.md) · [Design system](../design/design-system.md) · [Feature map](../../design/feature-map.html) · [Plan](../../PLAN.md)

Facts marked **[verified]** were checked against the hackathon rules/FAQ and Firebase docs on Nov 18–19, 2026.
Facts marked **[assumed]** must be confirmed by a validation spike (§9).

---

## 1. Requirements

### 1.1 Functional requirements

| ID | Requirement |
|---|---|
| F1 | One account, many workspaces (Personal, Group, Organisation) with roles Owner, Admin, Teacher, Learner |
| F2 | Turn source material (PDF, slides, images, audio, video, URL, text) into a versioned **Learning Pack** |
| F3 | Packs sync to every member device and work fully offline |
| F4 | On-device tutoring: explain, practice, rubric grading, hints, plans, handwriting reading, dictation clean-up |
| F5 | Cloud on demand: worked solutions, verification, chat, research, audio lessons, voice practice |
| F6 | Progress is local-first, syncs across a learner's devices, and is visible to the workspace's teachers |
| F7 | Teachers assign packs, run tests, and see batch mastery; admins see cost and savings |
| F8 | Any subject and level through subject profiles |
| F9 | Every AI call is routed and traced by one scheduler (the Kernel) |
| F10 | Sharing: private, workspace, copy-by-link; published pack versions are immutable |

### 1.2 Non-functional requirements

| Area | Target |
|---|---|
| Offline | Core study loop (F4) works with no network after first sync |
| Latency | On-device first word within 3 s on a capable device when warm, with a status message within 0.4 s; cloud first word within 3 s; UI never blocks on AI |
| Cost | Interactive study costs nothing per question on devices with a local model; cloud use is bounded per pack and per user |
| Availability | Reading and studying packs never depends on a cloud call succeeding |
| Security | No client can read or write another workspace's data; AI endpoints reject non-app and unauthenticated callers |
| Portability | Pack format and prompts are platform-neutral (web, Android, later iOS) |
| Accessibility | WCAG 2.1 AA for the web app |
| Operability | Model names, prompts, budgets and feature flags change without a release |

### 1.3 Constraints

| Constraint | Source | Design consequence |
|---|---|---|
| All AI inference must run through Firebase AI Logic | Hackathon FAQ **[verified]** | No direct calls to other model APIs; Kernel wraps only the Firebase AI Logic SDK |
| Both on-device and cloud inference must be used; hybrid quality is judged | Rules **[verified]** | Kernel uses all four inference modes, visible traces |
| App Check is enforced for Firebase AI Logic (since Nov 2, 2026) | Docs **[verified]** | App Check initialised before any AI call; debug provider in dev |
| Platforms: Web (Chrome), Android, iOS only; native desktop apps don't qualify | FAQ **[verified]** | Desktop = installable PWA |
| Public repo, open-source licence, no secrets or debug tokens committed | Rules **[verified]** | Config via env files excluded from git; secret scanning before push |
| Judging Dec 10–16, after quota accounts expire | Rules + quota form **[verified]** | Every Must feature runs on free tier + on-device |
| Spark plan: no Cloud Functions, no Cloud Storage | Storage FAQ **[verified]** | Client-only architecture, media in Firestore chunks ([ADR-001](adr/ADR-001-client-only-spark.md), [ADR-002](adr/ADR-002-media-storage.md)) |
| Linking billing makes all Gemini Developer API use pay-as-you-go | Pricing docs **[verified]** | Stay on Spark for the main project |
| Web on-device: Chrome desktop 158+ (Gemma 4 flag), single-turn, text + JPEG/PNG in, text/JSON out, ~9K tokens, no tools | Hybrid web docs **[verified]** | On-device prompts budgeted to ≤ 6K tokens; chat and tools are cloud-only |
| Android on-device: ≤ 4,000 tokens, ≤ 256 output tokens advised, foreground only, per-app quota, English/Korean validated | Hybrid Android docs **[verified]** | Smaller budgets per platform, backoff on BUSY |
| Hybrid mode doesn't support Live API, server prompt templates, or count tokens | Hybrid docs **[verified]** | Those features use cloud-only model instances |
| Firestore: 1 MiB per document; free quota 1 GiB, 50K reads, 20K writes per day | Firestore docs **[verified]** | Packs chunked; events batched per session |
| Realtime Database on the Spark plan allows 100 simultaneous connections | Realtime Database limits **[verified]** | Clients connect only while in a live room and disconnect on leaving |
| Firebase A/B Testing supports iOS and Android only | A/B Testing docs **[verified]** | Prompt experiments on the web use Remote Config variants plus Analytics |
| Firebase AI Logic per-user limit 100 RPM by default; provider limits apply per project | Quota docs **[verified]** | Client rate limiter + backoff; per-user limit lowered |
| One builder, 11 days | Reality | Thin apps over shared services; build in waves |

---

## 2. High-level design

### 2.1 Component diagram

```mermaid
flowchart TB
  subgraph Client["Client (web PWA · extension · Android)"]
    Shell["OS shell: launcher, command palette, status bar"]
    Apps["Apps: Pack Builder, Study, Snap & Solve, Answer Check, Ink, Dictation, Planner, Console ..."]
    subgraph Services["OS services"]
      Kernel["Kernel: router, rate limiter, job queue, traces"]
      Library["Library: pack store, versions, sync"]
      Learner["Learner model: event log, mastery, scheduling"]
      Policy["Policy: workspace settings, budgets, flags"]
    end
    Local[("IndexedDB + OPFS: packs, events outbox, queue, media")]
    Nano["On-device model (Chrome Prompt API / ML Kit)"]
  end
  subgraph Firebase["Firebase (Spark plan)"]
    AILogic["Firebase AI Logic gateway + App Check"]
    Auth["Authentication"]
    FS[("Firestore")]
    RTDB[("Realtime Database")]
    RC["Remote Config"]
    Obs["Analytics + Performance Monitoring"]
    Host["Hosting"]
  end
  Gemini["Gemini models (Developer API free tier)"]

  Shell --> Apps --> Services
  Kernel --> Nano
  Kernel --> AILogic --> Gemini
  Library <--> Local
  Learner <--> Local
  Library <--> FS
  Learner <--> FS
  Apps -. live rooms .-> RTDB
  Kernel -. traces .-> Obs
  Policy <--> RC
  Policy <--> FS
  Shell --> Auth
  Host -. serves .-> Client
```

There is no application server. Clients talk to Firebase directly; Firestore Security Rules are the authorisation layer and Firebase AI Logic is the AI gateway ([ADR-001](adr/ADR-001-client-only-spark.md)).

### 2.2 Primary data flows

**A. Material → pack (teacher, online)**
```mermaid
sequenceDiagram
  participant T as Teacher client
  participant K as Kernel
  participant G as Gemini (cloud)
  participant F as Firestore
  T->>K: build(sources, subject profile)
  K->>G: outline (structured output)
  G-->>K: concepts + source refs
  loop per section, rate-limited
    K->>G: explanations, questions, hints, rubrics
    G-->>K: JSON
  end
  K->>G: diagrams as SVG · verify numeric keys (code execution) · audio (TTS)
  K->>T: validated draft (Zod, 1 repair retry)
  T->>F: write version manifest + chunks, then publish
```

**B. Study (learner, offline-capable)**
```mermaid
sequenceDiagram
  participant L as Learner client
  participant K as Kernel
  participant N as On-device model
  participant F as Firestore
  L->>K: grade(answer, rubric)  [privacy: any, size: small]
  K->>N: ONLY_ON_DEVICE / PREFER_ON_DEVICE
  N-->>K: {score, per-step marks, confidence}
  K-->>L: result + trace (ran on-device, 0 cost)
  L->>L: append study event to local log
  Note over L,F: when online
  L->>F: flush session events, update progress summary
```

**C. Cloud task while offline:** the Kernel puts the task in the persistent job queue, the UI shows "queued", and the queue drains on reconnect.

### 2.3 Kernel contract

```ts
type RunTarget = 'device' | 'cloud';
interface Task<TOut> {
  kind: TaskKind;                    // 'explain' | 'grade' | 'hint' | 'solve' | 'pack.outline' | ...
  input: Part[];                     // text and inline image/audio/pdf parts
  schema?: Schema;                   // structured output
  needs?: Array<'tools.search' | 'tools.code' | 'tools.functions' | 'chat' | 'pdf' | 'audio' | 'video' | 'long-output'>;
  privacy?: 'device-only' | 'any';   // workspace policy can force device-only
  urgency?: 'interactive' | 'background';
  queueIfOffline?: boolean;
}
interface Trace { taskId: string; kind: TaskKind; target: RunTarget; mode: InferenceMode; model: string;
  reason: RouteReason; latencyMs: number; inTokensEst: number; outTokensEst: number; costEst: number; fellBack: boolean; }
interface Kernel {
  run<T>(task: Task<T>): Promise<{ output: T; trace: Trace }>;
  stream(task: Task<string>): AsyncIterable<string> & { trace: Promise<Trace> };
  status(): { device: 'ready' | 'downloading' | 'unavailable'; online: boolean; queued: number };
}
```

**Routing rules, in order** ([ADR-003](adr/ADR-003-kernel-routing.md)):

| # | Condition | Route | SDK mode |
|---|---|---|---|
| 1 | Task needs tools, chat, PDF/audio/video, or long output | Cloud; queue if offline | `ONLY_IN_CLOUD` |
| 2 | `privacy = device-only` (task or workspace policy) | Device; fail with a clear message if no local model | `ONLY_ON_DEVICE` |
| 3 | Input exceeds the platform token budget | Chunk for device if the task is chunkable, else cloud | per chunk |
| 4 | Offline | Device if available, else queue | `ONLY_ON_DEVICE` |
| 5 | Light interactive task, local model ready | Device, SDK falls back to cloud on failure | `PREFER_ON_DEVICE` |
| 6 | Local model not ready or unavailable | Cloud fast model | `PREFER_IN_CLOUD` |
| 7 | Cloud budget for this user/workspace exhausted | Device only; cloud features show "limit reached" | `ONLY_ON_DEVICE` |

**When the cloud fails for good (MD-440).** After the retry layer, a task the Kernel itself sent to the cloud runs once on the device instead of failing, if the ordinary router would run it there with the cloud out of reach (the same rule as the offline and allowance rows). The trace says `cloud-failed` with the class of error (auth, quota, server, network, busy, other; no message text), and the learner is told the cloud did not answer and the device is checking. It never applies to cloud-only work, tasks that need the cloud, device-only tasks, a move the learner asked for, a run that already streamed text, a user abort, or a device that is not ready; a fallback run is never moved back to the cloud. If both fail, the cloud's error is thrown.

Model instances are created once per configuration (the SDK requires a separate instance per mode): `deviceOnly`, `hybridLight`, `cloudFast` (`gemini-3.5-flash-lite`), `cloudSmart` (`gemini-4-hydrogen`), `cloudTools`, `tts`, `live`, and template models for Pack Builder. All model names come from Remote Config.

---

## 3. Deep dive

### 3.1 Data model (Firestore)

```
users/{uid}                              profile, settings, defaultWorkspaceId
users/{uid}/devices/{deviceId}           capabilities (local model state), lastSeen
users/{uid}/events/{sessionId}           append-only batch of study events for one session (≤ 300 events); startedAt and endedAt (epoch ms); the id is the session id, 5–200 characters of letters, digits, `_` `.` `-`; created once, never rewritten
users/{uid}/state/{workspaceId~packId}   the learner model's Snapshot (format 1): mastery per concept, card schedules, eventWatermark; rebuildable from the events, last writer wins
users/{uid}/notes/{noteId}               personal notes and highlights (first app; the rebuilt app keeps them as `note` records below)
users/{uid}/records/{kind~ref}           rebuilt app's own work, one JSON envelope each, last write wins: courses, packs, sources, passage chunks, tutor threads and messages, personal notes and highlights. Owner only; never written for a guest
users/{uid}/usage/{yyyymmdd}             trace counters: device calls, cloud calls, token and cost estimates

workspaces/{wid}                         name, type: personal|group|org, plan, policy, ownerUid, closedAt? (a group or organisation workspace is closed, never deleted)
workspaces/{wid}/members/{uid}           role: owner|admin|teacher|learner, batchIds[], inviteCode
workspaces/{wid}/invites/{code}          role, batchIds[], expiresAt, maxUses, uses, disabled (Admin and Teacher invites are single-use)
workspaces/{wid}/batches/{bid}           name, courseIds[]
workspaces/{wid}/sources/{sid}           metadata + extracted outline (original file stays on the uploader's device)
workspaces/{wid}/packs/{pid}             title, subjectProfile, level, language, currentVersion, visibility
workspaces/{wid}/packs/{pid}/versions/{v}            manifest: concept index, counts, chunk list, checksum, status draft|published|retired, publishedAt, retiredAt?
workspaces/{wid}/packs/{pid}/versions/{v}/chunks/{c} type: concepts|questions|examples|diagrams; payload as Bytes only (1 byte to 900 KB, UTF-8 JSON), bytes, checksum
workspaces/{wid}/packs/{pid}/audio/{aid}              audio lesson: concept, mode, transcript lines, duration, checksum (made after publishing; see ADR-002 amendment)
workspaces/{wid}/packs/{pid}/audio/{aid}/chunks/{c}   Opus-in-Ogg piece, Bytes ≤ 900 KB, at most 8
workspaces/{wid}/assignments/{aid}       packId, version, batchIds[], dueAt
workspaces/{wid}/tests/{tid}             questionIds[], window, duration
workspaces/{wid}/tests/{tid}/submissions/{uid}       answers, device grades, flags, teacher review
workspaces/{wid}/progress/{uid_pid}      teacher-visible summary: mastery per concept, counts, lastActive
workspaces/{wid}/usageByUser/{uid_yyyymm}            per-user monthly counters for the cost meter
shares/{token}                           { wid, pid, version } for copy-by-link
workspaces/{wid}/grants/{uid_pid}           { uid, pid, version, token }: a copy-by-link recipient presents the token once; the grant lets them read that one published version while the link stands
workspaces/{wid}/removed/{uid}           removal marker: written with a member's removal, blocks joining again until an Owner/Admin clears it
```

Design notes:
- **Roles without custom claims.** Custom claims need the Admin SDK (a server). Rules instead read `workspaces/{wid}/members/{request.auth.uid}`. This costs one extra document read per rule evaluation.
- **Invites without a server.** The invite code is the document ID (128-bit random), so knowing it is the capability. A user may create their own member document only if it copies role and batches from a valid, unexpired invite; `getAfter()` checks that `uses` was incremented in the same batch.
- **Packs are immutable per version.** Editing creates `versions/{v+1}`. Concept and question IDs are stable across versions so progress carries over.
- **Chunks ≤ 900 KB** leave headroom under the 1 MiB document limit. Audio is stored as Firestore `Bytes` (no base64 overhead).
- **Teacher-visible progress is a separate document** written by the learner's client, so rules can grant teachers read access to summaries without exposing the learner's private notes or raw event log. It is the learner model's `ProgressSummary` plus the owner's `uid` and the write time `updatedAt`.
- **Chunk payloads are Bytes only.** Only Bytes can have its size bounded in the security rules, so text chunks are UTF-8 JSON bytes (1 byte to 900 KB) with their real size and a SHA-256 checksum next to them.
- **Versions are retired, not deleted.** An Owner or Admin can mark a published version `retired` so its chunks can be removed; the version document stays. A workspace is likewise closed (`closedAt`, set once by the Owner) and never deleted: after that nobody counts as a member.
- **Two staff members publishing (MD-354).** Another staff member's draft is protected for 10 minutes, measured on the server's clock: the client sets the pack's `updatedAt` with `serverTimestamp()`, reads it back and compares it with the draft's server `createdAt`. Discarding is refused while the draft is younger, an older one counts as abandoned, and if server time cannot be had (offline, rejected) the draft is kept and the publish says someone else is publishing. Publishing re-reads the draft before committing (still ours, same chunk checksums), and the commit is a transaction that re-reads the draft and the pack (`currentVersion` is the version before). If the commit times out, the server is read and a version that is published, ours and has our checksum is adopted, so a timed-out publish never makes a duplicate version.
- **A version keeps its own title, level and language**, so a later rename of the pack does not change what an earlier version says; older versions fall back to the pack document.
- **Staff invites are single-use.** An Admin or Teacher invite has `maxUses` 1; only Learner invites can be used more than once.
- **Notes always live in the personal database.** A note or highlight made while a group workspace is open is written to the person's own `users/{uid}/records`, never to the group; notes made earlier in a group workspace move once.
- **Writes under `users/{uid}` and sign-in (planned, MD-345).** Today only `records` requires a signed-in, non-guest account (a guest's work stays on the device). The plan is the same rule for every write under `users/{uid}`; until it is in the rules, treat the other paths as owner-only.

### 3.2 Learner state: event-sourced, local-first ([ADR-004](adr/ADR-004-event-sourced-learner-state.md))

- Every interaction appends an event: `{id, ts, deviceId, packId, conceptId, questionId?, type, outcome, confidence, durationMs}`.
- Events are written to an IndexedDB outbox first, then flushed in one document per session.
- Mastery and flashcard schedules (FSRS) are **derived** by replaying events in `(ts, deviceId, id)` order. Replaying is deterministic, so two devices that studied offline converge to the same state after sync.
- `users/{uid}/state/{workspaceId~packId}` is a cached snapshot with an `eventWatermark`; a device loads the snapshot and replays only newer sessions. Pack ids are only unique inside one workspace, so the document id carries both.
- **Sync from any tab.** One tab at a time (the leader, by a Web Lock) talks to Firestore. A tab that is not the leader hands its sync, flush and upload to the leader and mirrors the leader's state, so work done in any open tab reaches the account.

### 3.3 Local storage and caching

| Data | Store | Why |
|---|---|---|
| Pack chunks, by `packId@version` | IndexedDB (Dexie) | Large, immutable, explicit eviction; integrity checked by checksum |
| Audio and source files | OPFS | Binary, streamed playback, not counted against Firestore cache |
| Small synced docs (workspace, members, assignments, progress) | Firestore persistent cache (multi-tab) | Built-in offline reads and queued writes |
| Events outbox, job queue, traces | IndexedDB | Must survive reloads and offline periods |
| App shell and assets | Service worker (Workbox precache) | PWA opens offline |
| Remote Config values | Remote Config local cache + bundled defaults | Works on first offline launch |

Pack sync: on assignment or save, the client reads the version manifest, downloads missing chunks, verifies the checksum, then marks the pack available offline. A new version downloads in the background and swaps in at the next session start.

### 3.4 Job queue and rate limiting

There are two queues. Background work (pack builds, source reads) is the **jobs runtime**: a persistent queue in IndexedDB with states `queued → running → done | failed | cancelled`, a caller-chosen id as the idempotency key, and a Web Lock so only one tab runs jobs. Pack builds are multi-step jobs with checkpointing after every step, so a closed tab resumes where it stopped. One Web Lock per build id (`pack-build:<id>`) means a second start or resume of a running build is refused (`BuildBusyError`), and starting a build over a saved unfinished one is refused (`BuildExistsError`). The build's calls share one abort: the first lane to pause or fail stops the calls the others have in flight. The rest of this section is the **Kernel's offline queue**: AI tasks that need the cloud and were asked for while offline.

- **Pacing.** Token-bucket limiter per model class (its config is validated: a bucket that could never refill falls back to the default) plus a concurrency and per-minute pacer. On `429` or `503`: exponential backoff with jitter (2 s base, 60 s cap, 4 calls including the first), then the task is parked and surfaced to the user. A daily quota is not retried.
- **Durable and per person.** Waiting tasks are rows in a database of the signed-in person's own (`learning-os-kernel-<uid>`), so they survive a restart and nobody else on the device can read or run them. Sign-out deletes that database, and so does a direct switch to another person. If the device cannot store the row (a private window, blocked site data) the task waits in memory and is shown as **not kept on this device**: it is lost if the tab closes.
- **One run per task.** A drain claims a task before it runs it (a single IndexedDB transaction) with a 5-minute lease and the claimant's tab id. A claim whose tab no longer holds its tab lock is taken back at once; otherwise the lease runs out. The answer is handed to a screen only after the task has left the queue, so it is delivered at most once. A crash after the call but before the removal can repeat the cloud call, never the delivery. Tabs take turns under a per-person Web Lock; "running" is shown only while the tab holds it, and a tab gives up waiting for it after 10 minutes.
- **Failure isolation.** One failing task never stops the others. A call that hangs is cut off after 3 minutes and releases the lock. A failure that says nothing about the task (offline, a dropped connection, a busy or failing server, a quota) keeps the task and its attempts; after 20 of those the next counts. A deterministic failure (a refusal, a bad request) or a timeout counts as an attempt, and after 3 the task is dropped with a notice. Since MD-440 a waiting task whose cloud call fails for good (section 2.3) finishes on the device when the device could do it, instead of backing off and retrying in the cloud.
- **Cancel and person switch.** Cancelling a running task aborts its call and its answer is never delivered. A drain belongs to the person who started it: if they sign out or someone else signs in, it stops before every step and writes nothing, delivers nothing, records no trace and says nothing to the next person.
- **Retention.** A waiting task is dropped after 14 days. One that holds a photo or a file is dropped after 1 day, with the notice "A photo waiting over a day was removed. Snap it again."
- **Share meter.** The on-device counts of device and cloud runs are rebuilt from the person's stored traces after a restart, never below what is already counted.

### 3.5 Pack Builder pipeline

| Step | Model / tool | Output | Failure handling |
|---|---|---|---|
| Ingest | Local: pdf.js page split, image downscale, audio duration check | Parts ≤ 20 MB per request | Reject oversize with a clear message; split by pages |
| Outline | `gemini-4-hydrogen`, structured output, server prompt template | Concepts with source page refs | Retry once with schema error fed back |
| Sections (parallel, limited) | `gemini-4-hydrogen` | Explanations ×3 levels, questions, hint ladders, rubrics, worked examples, 3–5 key points (one sentence each, taken from the concept's own material, cleaned and de-duplicated when assembling; a concept with fewer than 3 distinct points gets none) | Per-section retry; failed sections flagged for the teacher |
| Diagrams | `gemini-4-hydrogen` writes SVG/Mermaid ([ADR-006](adr/ADR-006-diagrams-as-code.md)) | Sanitised SVG | Drop diagram on invalid output |
| Verify | Code execution | Numeric answer keys confirmed or flagged | Flag, never silently change |
| Audio | `gemini-3.8-flash-tts` | Audio encoded to Opus in the browser, chunked | Skip audio; pack still valid |
| References | Google Search grounding | Citations | Optional step |
| Assemble | Local: Zod validation, IDs, checksum | Draft version | Block publish on validation errors |
| Review + publish | Teacher | Immutable version | n/a |

### 3.6 Prompts and configuration ([ADR-005](adr/ADR-005-prompt-management.md))

- **Hybrid and on-device prompts:** Remote Config (JSON per task kind: system text, template, schema ID, token budget). Server prompt templates aren't supported in hybrid mode.
- **Cloud-only Pack Builder prompts:** server prompt templates (Preview), referenced by template ID from Remote Config.
- **Subject profiles:** Remote Config JSON presets (question mix, tools, tone, level defaults).
- Repo `prompts/` is the source of truth; a script deploys the Remote Config template.

### 3.7 Security

| Threat | Control |
|---|---|
| Cross-workspace data access | Firestore rules keyed on membership and role; emulator tests cover the full role × collection matrix |
| Abuse of the Gemini quota | App Check enforced (reCAPTCHA Enterprise on web, Play Integrity on Android), authenticated-users-only mode for AI Logic, per-user rate limit lowered from 100 RPM, API key restricted by HTTP referrer and API allowlist |
| Prompt injection via uploaded material | Source text is always passed as delimited data; tool use is limited to an allowlist of local functions; pack output is schema-validated; no model output is executed |
| Malicious SVG or Markdown in packs | DOMPurify with an SVG profile; no scripts, external references or event handlers; sanitised again at render time (the same allowlist, ids prefixed per drawing, size limits) and rendered inline so it follows the light and dark themes; no frame or image sandbox |
| Leaked secrets in a public repo | `.env*` and debug tokens git-ignored; secret scan before each push; only public Firebase config in client code |
| Invite code guessing | 128-bit random codes, expiry, max uses, disable switch |
| Guest abuse | Anonymous auth with tighter cloud limits; upgrade via account linking keeps data |

### 3.8 Error handling

- Every AI failure maps to one of: *retrying*, *queued for later*, *switched to on-device*, *needs your attention*. The UI never shows a raw error.
- Structured output that fails validation gets one repair attempt with the validation error, then, when the handoff policy allows it (online, not device-only, a kind that may move; see `packages/kernel/src/policy.ts`), one run in the cloud with the reason `escalated-invalid-output` in the trace, and only then a safe fallback (for grading: "couldn't grade this one, try again or send to teacher"). The policy table is the single source of truth for where each kind of task starts and when it may move.
- Sync conflicts can't lose study data because events are append-only; snapshot writes are last-writer-wins and rebuildable.

### 3.9 Live rooms: presence and group quiz (Realtime Database)

Firestore holds everything durable. Realtime Database holds only short-lived room state, where many small updates per second matter ([ADR-009](adr/ADR-009-realtime-database-live-rooms.md)).

```
/rooms/{wid}/{roomId}/meta               hostUid, packId, questionIds[], state: lobby|question|reveal|done, currentIndex, questionStartedAt
/rooms/{wid}/{roomId}/presence/{uid}     displayName, joinedAt        (removed automatically with onDisconnect)
/rooms/{wid}/{roomId}/answers/{i}/{uid}  choice, answeredAfterMs
```

- Only the host writes `meta`. Each member writes only their own `presence` and `answers` entries, once per question, and only while `state` is `question`.
- The client calls `goOnline()` when entering a room and `goOffline()` on leaving, so idle users don't hold one of the 100 free connections.
- A room is capped at 40 participants. The 100 connections are shared by every room in the project, so the app shows "room is full" rather than failing.
- When a room ends, each client records its own results as ordinary study events in Firestore, and the room is deleted.
- Realtime Database needs its own rules file (`database.rules.json`) and tests; membership is checked against a mirror of the member list written into the room by the host.

### 3.10 Measurement and prompt experiments

- **Performance Monitoring:** the Kernel reports two custom timings per call, first word and total, with attributes for target (device or cloud), task kind and whether it fell back.
- **Analytics:** events for the study funnel (`pack_opened`, `question_answered`, `hint_used`, `solution_viewed`, `session_completed`). No free text and no answer content is sent.
- **Prompt experiments:** Remote Config holds named variants of a prompt. The client picks a variant from a stable hash of the user id, sets it as an Analytics user property, and results are compared in Analytics. This replaces Firebase A/B Testing, which doesn't support web apps.

---

## 4. Scale and reliability

### 4.1 Load estimates

Assumptions per active learner per day: 3 study sessions, 60 AI interactions, 90% on-device where a local model exists.

| Resource | Per learner / day | Free quota | Headroom |
|---|---|---|---|
| Firestore writes | ~6 (3 session event docs, progress summary, usage, state) | 20,000 | ~3,300 daily learners |
| Firestore reads | ~30 (membership checks, assignments, manifests) | 50,000 | ~1,600 daily learners |
| Pack download | ~10 reads once per pack version per device | included above | n/a |
| Cloud AI calls | ~6 (10% of interactions) | project rate limits **[assumed]** | measure in spike S4 |
| Stored data | Pack ≈ 0.4 MB text + diagrams, ≈ 2 MB with 5 min audio | 1 GiB | ~500 packs with audio |

Pack build: ≈ 10–14 cloud calls per chapter, paid once and shared by the whole batch. For a batch of 200 learners that is < 0.1 cloud calls per learner for the content itself.

By this estimate the free plan carries about 1,600 daily learners, which covers the hackathon demo and a pilot. Beyond that, see §4.3.

### 4.2 Reliability

- **Study never depends on the network:** packs, the on-device model and the event log are all local.
- **Graceful degradation ladder:** local model → cloud fast model → queued → deterministic fallback (multiple-choice grading, flashcards and reading need no AI at all).
- **Kill switches** in Remote Config per app and per model.
- **Monitoring:** AI monitoring in the Firebase console for cloud calls; client traces aggregated to `usage` documents for on-device calls (the console can't see those); Performance Monitoring for latency in the field.

### 4.3 Growth path (what changes at scale)

| Trigger | Change |
|---|---|
| > ~1,000 daily learners or media-heavy packs | Move to Blaze; media to Cloud Storage; revisit Gemini billing or use Agent Platform |
| Need hard budget enforcement and audit | Cloud Functions callable proxy or per-tenant quotas; server-side usage ledger |
| Long pack builds, lecture video | Server-side build workers (Cloud Run jobs) instead of the teacher's tab |
| Large organisations | Custom claims for roles (fewer rule reads), SSO, per-tenant Firestore databases |
| Search across many packs | Embeddings and vector search (not available through Firebase AI Logic today) |
| Dashboards over thousands of learners | Scheduled server aggregation instead of client-side sums |

---

## 5. Trade-off analysis

| Decision | We gain | We give up | Mitigation |
|---|---|---|---|
| Client-only on Spark | Zero cost, no backend to build, fits the hackathon | Hard server-side enforcement of budgets; builds need an open tab | App Check + auth-only + per-user limits; resumable jobs |
| Media in Firestore chunks | Stays on the free plan | Awkward for large media; 1 GiB ceiling | Opus audio, SVG diagrams, storage abstraction to swap in Cloud Storage |
| Kernel pre-routes before the SDK's own fallback | Privacy classes, chunking, budgets, queueing, traces | More code than plain `PREFER_ON_DEVICE` | Table-driven router with exhaustive unit tests |
| Event-sourced progress | Lossless multi-device merge | Replay cost, more complex than a counter | Snapshots with watermark |
| Diagrams as code | Free tier, crisp, editable, small | Less illustrative than generated images | Image diagrams for demo packs while credits last |
| Prompts in Remote Config | Change without release, shared across platforms | Prompts are visible to clients | Pack Builder prompts in server templates |
| Membership-doc roles | No server needed | Extra rule reads | Cache membership client-side; claims later |

---

## 6. Hackathon requirement traceability

| Requirement | Where it is met |
|---|---|
| Gen AI app built with Firebase AI Logic | Kernel wraps only the Firebase AI Logic SDK (web and Android) |
| Hybrid inference: on-device + cloud | Routing rules §2.3; traces and badges on every result |
| Web (Chrome) with Gemini Nano | PWA + extension, `initializeDeviceModel` on first interaction |
| Android with Gemini Nano | Kotlin app with `firebase-ai-ondevice` (wave 7) |
| App Check | Enforced; reCAPTCHA Enterprise on the hosted app, debug provider for local development |
| Other Firebase products encouraged | Auth, Firestore, Realtime Database, Remote Config, Hosting, Analytics, Performance Monitoring |
| Public repo, open-source licence, run instructions | Apache-2.0, README with setup, emulator config |
| AI Logic imported and called at runtime | `packages/kernel` entry point |
| No secrets in repo | §3.7 |
| Hosted project URL | Firebase Hosting, installable PWA |
| Works during judging without paid credits | Must features use free tier and on-device only |

---

## 7. Feasibility

| Capability | Feasibility | Basis | Risk and fallback |
|---|---|---|---|
| On-device text, streaming, JSON/enum output (web) | High | Hybrid web docs | Quality varies by task; rubric-anchored prompts |
| On-device image input (photos of questions) | High | Hybrid web docs (JPEG/PNG) | Dense pages may exceed budget; crop/downscale |
| Handwriting reading on-device | Medium **[assumed]** | Image input is supported; accuracy unknown | Cloud read when confidence is low (spike S2) |
| Rubric grading on-device | Medium **[assumed]** | Small model, but rubric and answer key are supplied | Low-confidence items go to cloud or teacher (spike S1) |
| Pack generation from PDF/audio/video | High | Cloud multimodal, 1M context, structured output | 20 MB request limit; split inputs |
| Server prompt templates | High (Preview) | Docs | Fall back to client prompts from Remote Config |
| Search grounding, code execution, function calling, chat | High, cloud only | Models page | Not available on-device; routed by rule 1 |
| TTS audio lessons | High | TTS models are free tier | Browser-side Opus encoding needed (spike S5) |
| Voice viva (Live API) | Medium | Free preview model; not usable in hybrid | Could-ship; cloud-only instance |
| Image diagrams, Argon/Carbon | High until ~Nov 24 | Quota account | Not a runtime dependency |
| PWA install + offline | High | Standard web platform | Model download needs a user gesture and disk space |
| Local model hardware requirements | Medium **[assumed]** | Chrome built-in AI needs a capable machine (about 20 GB free disk to install, and about 3 GB of GPU memory recommended) | Verify on the dev PC (spike S0); cloud fallback otherwise |
| Chrome extension with Prompt API + App Check | Medium **[assumed]** | Prompt API is available to extensions; reCAPTCHA doesn't fit extension pages | Debug token for submission; run AI in the side panel page (spike S3) |
| Smart dictation | Medium | Cloud transcription through Firebase AI Logic, then on-device clean-up via the Kernel ([ADR-008](adr/ADR-008-speech-input.md)) | Needs a connection by default; the platform's speech input stays off unless the organisers approve it |
| Android on-device | Medium | Docs + device list | No confirmed Nano 4 device; could-ship |
| Free-tier rate limits for pack builds | Unknown **[assumed]** | Limits depend on the project | Measure (spike S4); limiter + queue |
| Hard budget caps | Low on Spark | No server | Advisory caps now; server enforcement later |

---

## 8. What to revisit as the system grows

1. Server-side components (budget enforcement, pack build workers, aggregation).
2. Media storage (Cloud Storage) and the Gemini billing model once on Blaze.
3. Roles via custom claims and SSO for organisations.
4. Semantic search over packs.
5. On-device model quality per platform, as Nano versions change (Hybrid Lab re-run).
6. Privacy modes per region (data residency), once selling to schools.

---

## 9. Validation spikes (before building on an assumption)

| ID | Question | Pass criterion | Time box |
|---|---|---|---|
| S0 | Does the dev PC run the local model in Chrome? | `initializeDeviceModel` completes; text and image prompts answer | 1 h |
| S1 | Is on-device rubric grading good enough? | ≥ 80% agreement with cloud grades on 40 sample answers | 3 h |
| S2 | Can the local model read handwriting? | ≥ 85% of steps read correctly on 15 handwritten pages | 2 h |
| S3 | Do the SDK and App Check work in an installed PWA and an extension side panel? | On-device and cloud calls succeed in both | 2 h |
| S4 | What are the real free-tier limits? | A 30-page PDF builds a pack without manual retries | 2 h |
| S5 | Can TTS audio be encoded and chunked in the browser? | 5-minute lesson stored in ≤ 3 chunks and plays offline | 2 h |
| S6 | Do membership-based rules and invites hold? | Emulator tests for the role matrix pass | 3 h |
