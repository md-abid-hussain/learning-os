# Agent rework plan (Nov 27, 2026)

**Status:** approved by the owner on Nov 27, about 23:00 IST, with every recommendation in section 5 (D1 to D6 are all option (a)). Sessions 1 to 4 run on Opus 5.5: high effort for sessions 1, 2 and 3, medium for session 4. The new wording for the `cost-scales-with-content` claim (D1) is put to the owner when the README and claims are updated on Nov 30.
**Why:** the owner tested the hosted app as a guest on Nov 27 and reported the problems listed in section 1.
**Time left:** written 22:50 IST on Nov 27. Submission closes Dec 1, 03:30 IST, which leaves about 76 hours.

Sections:

1. Everything that was reported
2. How it works today
3. Target architecture
4. Each complaint: change and acceptance test
5. Decisions for the owner
6. Delivery: sessions, files, order, timeline
7. Documents, ADRs and claims to update
8. Risks

---

## 1. Everything that was reported

Each item is numbered here and used throughout the plan.

| # | Reported |
|---|---|
| C1 | Search can't tell whether the input is a question, a command or something else |
| C2 | Voice: nothing appears in the box while you speak. After processing, the answer shows up underneath while the box stays empty |
| C3 | No history: leave the page, come back, and the answer is gone |
| C4 | No web search: asked about Unreal Engine 5.8, it said 5.8 doesn't exist |
| C5 | Can't create a syllabus from a link, a web search, or a goal ("what I want to build") |
| C6 | No reuse: every user regenerates the same course (software engineering, algebra). Users should include or exclude topics, and only what's missing should be generated, stored and reused |
| C7 | Snap & Solve always says the image isn't clear |
| C8 | The Library agent is dumber than a plain model and can't answer simple questions |
| C9 | The Tutor doesn't answer; it asks a question back |
| C10 | Study looks hardcoded: the QA course exists but Study doesn't show it |
| C11 | The Library is useless |
| C12 | Notes: you have to type or paste everything. No file import, and no "ask the agent, it searches the web, I approve, it adds" |
| C13 | The Lab is useless for a user and should be something else |
| C14 | Jobs stall while you use the app and only move when you stop |
| C15 | Diagram spam: every unit gets diagrams, even when not needed, instead of reusing free ones that already exist |
| C16 | While a unit builds (18 of 20 done) you can't see any of it |
| C17 | Cancelling a unit build leaves a blank card instead of keeping what was built |
| C18 | After a refresh the state is inconsistent ("picking up where it stopped") |
| C19 | The roadmap visual is poor |
| C20 | The UI is poor throughout |
| C21 | Agents were asked for wherever a model is used; instead the model got dumber |
| C22 | All of the above happens as a guest, without signing up, so the guest experience has to be first-class |

Seen in the screenshots:

| # | Seen |
|---|---|
| S1 | Two courses highlighted in the sidebar at once |
| S2 | The result chip reads "Cloud 15 s credits": an internal project name, in monospace |
| S3 | "Gettysburg Address (Argon)": the model tier leaks into titles |
| S4 | Tutor: "used 141 passages from Gettysburg Address (Argon) and 5 more" for an Unreal question |
| S5 | The Jobs tray and the unit card disagree (7 of 17 against 8 of 17); a tooltip covers the controls |
| S6 | A building card has an empty body, or only a bar |
| S7 | "Partly unverified" warning shown on a reply that is just "I don't know" |
| S8 | 23 s in the cloud for a non-answer |
| S9 | Notes: the editor is open and the "No notes yet" empty state shows under it at the same time |

---

## 2. How it works today

### 2.1 The overall shape

Every AI feature is **one prompt, one answer**. A screen builds a prompt, the Kernel routes it to the device (Gemma) or the cloud (Gemini through Firebase AI Logic), and the text comes back. No screen uses tools, does more than one step, or acts for you. The agent runner from ADR-010 ([`runAgent`](../../packages/kernel/src/agent.ts)) exists and has tests, but **nothing calls it**.

```
 Screen ──(one prompt)──► Kernel ──► device model (Gemma)
                              └────► cloud model (Gemini via Firebase AI Logic)
                                        └─ Google Search only when a switch is on
 Results live in React state, except Tutor threads, which are saved.
```

### 2.2 Area by area

| Area | How it works today | Code | Why it fails |
|---|---|---|---|
| Omnibar / search | Regex rules sort the input into 4 intents (question, link, syllabus, command). The device model decides only when the rules are unsure *and* the device is ready. A "question" is one prompt that knows only your course titles. A "command" makes the model write the thing as plain text | [`data/intent.ts`](../../apps/app/src/data/intent.ts), [`omnibar/engine.ts`](../../apps/app/src/features/omnibar/engine.ts) | C1, C21: regex is not understanding, and a "command" can't do anything |
| Library Ask | Keyword search (BM25 in a worker), device rerank, top **6 passages**, then one prompt: "answer ONLY from the passages, otherwise say so". The answer lives in React state | [`library/lib/ask.ts`](../../apps/app/src/features/library/lib/ask.ts), [`useLibraryAsk.ts`](../../apps/app/src/features/library/lib/useLibraryAsk.ts) | C8, C3, S7, S8: a miss in 6 keyword hits means "not in your passages". "What have I added?" isn't a search, so it finds nothing. No web, no general knowledge, no history |
| Library import of a page | The cloud model is asked to *re-type* the page from URL context; that text is cut into ~250-token passages | [`library/lib/handlers.ts`](../../apps/app/src/features/library/lib/handlers.ts) `fetchPage` | C11: pages come in thin (the Devpost page gave 3 passages), and you can't see what was stored |
| Library screen | A list of sources and an ask bar. You can't open a source to read it, and there are no actions on it | [`LibraryPage.tsx`](../../apps/app/src/features/library/LibraryPage.tsx) | C11 |
| Tutor | Scope is one course or "everything", and everything includes the 3 seeded sample courses. One prompt per turn. **The default mode is "Guide me"**, whose prompt forbids giving the answer first. The web is used only when the Web switch is on. Threads are saved | [`tutor/lib/turn.ts`](../../apps/app/src/features/tutor/lib/turn.ts), [`useTutor.ts`](../../apps/app/src/features/tutor/lib/useTutor.ts) | C9, C4, S4 |
| Voice | The microphone records; after you stop, the audio is transcribed in the cloud and tidied on the device. Then `onText` puts the text in the box **and submits at once** | [`voice/MicButton.tsx`](../../apps/app/src/features/voice/MicButton.tsx), [`LibraryPage.tsx:216`](../../apps/app/src/features/library/LibraryPage.tsx) | C2 |
| Snap | Photo downscaled, then the read prompt runs with `maxOutputTokens: 120`. A thinking model can use that budget before it writes anything, so the reply is empty and empty is reported as "not clear". Anything that isn't a question also comes back UNREADABLE | [`prompts/tutor/snap-read.json`](../../prompts/tutor/snap-read.json), [`snap/lib/flow.ts`](../../apps/app/src/features/snap/lib/flow.ts) | C7 (most likely cause; needs a real-photo test) |
| New course | Paste, PDF or photo of a syllabus, which the cloud parses into units and topics. In review you can rename, reorder or remove **units**; topics are only counted. Then you choose where to build, auto-build and Web | [`NewCourse.tsx`](../../apps/app/src/features/course/NewCourse.tsx), [`course/lib/syllabus.ts`](../../apps/app/src/features/course/lib/syllabus.ts) | C5: no goal, no link, no research. C6: no topic choice |
| Unit build | A `unit.build` job (up to 3 at once). A cloud "study brief" is written from the topic titles (Google Search if Web is on), then the Pack Builder pipeline runs: outline, sections (3 in parallel), **one diagram call per concept**, verify, assemble. A checkpoint is saved after each step. **The pack is written only at the very end** | [`course/lib/build.ts`](../../apps/app/src/features/course/lib/build.ts), [`pack-builder/src/pipeline.ts`](../../packages/pack-builder/src/pipeline.ts) | C15, C16 |
| Cloud pacing | **One** pacer for all cloud calls: 3 in flight and 12 starts a minute (sized for the free plan). Interactive calls always go first. Three builds × 3 lanes want 9 slots and get 3 | [`kernel/src/pacing.ts`](../../packages/kernel/src/pacing.ts), [`jobs/runtime.ts`](../../apps/app/src/jobs/runtime.ts) | C14: each click jumps the queue, so builds crawl while you use the app |
| Cancel | The job moves to `cancelled` and the handler returns "stopped" **without touching the unit**, which stays "Building". The card has no job, so it shows no bar and no buttons. Finished sections stay in the checkpoint, unseen | [`build.ts` handler](../../apps/app/src/features/course/lib/build.ts), [`jobs/src/runtime.ts` cancel](../../packages/jobs/src/runtime.ts) | C17 |
| Refresh | The card rebuilds its state from the job's progress label, and the step list is lost. Since #349 a resumed build says "picks up where it stopped", but the card still loses its steps and counts | [`CoursePage.tsx`](../../apps/app/src/features/course/CoursePage.tsx) | C18, S5, S6 |
| Roadmap | One vertical flow diagram of every unit, in a box capped at 480 px | [`CoursePage.tsx`](../../apps/app/src/features/course/CoursePage.tsx) `FlowView` | C19 |
| Study | Every pack on the device, plus **3 sample courses seeded on the first run for every guest**. Units that aren't built, or are still building, don't appear | [`data/seed.ts`](../../apps/app/src/data/seed.ts), [`study/lib/usePacks.ts`](../../apps/app/src/features/study/lib/usePacks.ts) | C10, S4 |
| Notes | A Markdown box plus highlights from Learn, saved in the personal database. No import and no AI | [`notes/NotesPage.tsx`](../../apps/app/src/features/notes/NotesPage.tsx) | C12, S9 |
| Lab | Usage, Compare, Benchmark and Device tabs: tools for developers and judges | [`lab/LabPage.tsx`](../../apps/app/src/features/lab/LabPage.tsx) | C13 |
| Sharing | Packs live per device, and per workspace in Firestore for Classroom. No catalog is shared between people, so everyone rebuilds | [`firestore.rules`](../../firestore.rules) `workspaces/{wid}/packs` | C6 |
| Guest | Anonymous auth, data on the device, the same screens | [`auth/AuthProvider.tsx`](../../apps/app/src/auth/AuthProvider.tsx) | C22 |

---

## 3. Target architecture

### 3.1 The shape

```
┌──────────────────────────────────── Screens ────────────────────────────────────┐
│ Omnibar · Library · Tutor · Notes · New course · Snap · Study · Course · Lab    │
└───────────────┬─────────────────────────────────────────────────┬───────────────┘
                │ ask(text, scope, surface)                       │ approve / edit / dismiss
       ┌────────▼─────────┐                                ┌──────┴───────────┐
       │ Front door       │ deterministic: link, file,     │ Proposal cards   │
       │ (on the device)  │ long outline, offline, "/cmd"  │ add source · note│
       └──┬────────────┬──┘                                │ course · build   │
  offline │            │ online                            └──────▲───────────┘
          │            │                                          │ proposals
 ┌────────▼───────┐  ┌─▼──────────────────────────────────────────┴─────────────┐
 │ Device answer  │  │ Study agent: runAgent on the Kernel (cloud)               │
 │ Gemma, from    │  │ tools: list_library · search_library · read_source ·      │
 │ built units    │  │ read_unit · learner_state · web_search · read_url ·       │
 │ (as today)     │  │ search_catalog · open · propose_* (needs your approval)   │
 └────────────────┘  └──┬──────────────┬──────────────┬──────────────────────────┘
                        │              │              │
                 IndexedDB       Firestore catalog   Kernel calls with Google Search
                 (your data)     (shared units)      or URL context
                                                     (every call traced)

 Background: jobs runtime ─► Pack Builder (topic plan → catalog lookup → build only what's
             missing → publish to catalog) with fair cloud pacing and progressive packs.
```

### 3.2 Principles

1. **Answer first.** Every ask surface gives a real answer. It cites your material when that covers the question, uses the web when it doesn't or when the question is about recent things, and otherwise answers from general knowledge and says so. "Your passages don't contain this" is never a whole answer.
2. **The model chooses the action, not regex.** Intent comes from which tools the agent calls. Only the unambiguous cases (a bare link, a dropped file, being offline) are decided in code, because they need no model.
3. **The agent proposes; you approve.** Anything that saves or spends (a source, a note, a course, a build) comes back as a card you approve, edit or dismiss. Nothing is written without your click.
4. **Built once, reused by everyone.** Topic content goes into a shared catalog. A new course pulls what already exists and builds only what's missing.
5. **Hybrid stays real.** Online, ask surfaces run the cloud agent. Offline, the device answers from built units (as today). Practice, marking, hints, cards, the read-aloud clean-up and reranking stay on the device. Every call, including web search and live transcription, goes through the Kernel and is traced.
6. **Nothing is lost.** Questions and answers are saved. A cancelled build keeps what it built, and after a refresh you see the same state you left.
7. **Nothing in the way.** No seeded sample courses mixed into your study, no internal names (project or model tier) in the interface, and no warnings on non-answers.

### 3.3 The study agent

**Where it lives:** a new `apps/app/src/agent/` (tools, proposals, the history store and a `useAgent` hook) on top of `runAgent` in `packages/kernel`. `runAgent` gains: streaming of the final turn, live step events for the UI, and proposal results that stop the loop and wait for you.

**Tools.** The model can call only these.

| Tool | What it does | Runs where | Needs approval |
|---|---|---|---|
| `list_library` | Your courses, units (with status), sources (kind, title, passage count) and notes count | Device data | No |
| `search_library(query, courseId?)` | BM25 plus device rerank over passages, unit content and notes. The agent calls it several times with rephrasings | Device | No |
| `read_source(sourceId, part?)` | The full stored text of a source, in parts | Device | No |
| `read_unit(packId, conceptId?)` | A unit's concepts: explanations, key points, questions | Device | No |
| `learner_state(courseId?)` | Weak concepts, cards due, last studied | Device | No |
| `web_search(query)` | Its own Kernel call with Google Search grounding: answer text, source list, and Google's search suggestions (which must be shown) | Cloud | No |
| `read_url(url)` | Kernel call with URL context: the page text, read in parts if it's long | Cloud | No |
| `search_catalog(subject, topics[])` | Units and topics already built in the shared catalog | Firestore | No |
| `open(route)` | Go to a unit, practice, a course or a page ("quiz me on unit 2") | App | No |
| `propose_source(url \| query)` | Card: add this page or this search as a source, then ingest it | App | **Yes** |
| `propose_note(title, markdown, citations, unitId?)` | Card: the drafted note, editable, then saved to your personal notes | App | **Yes** |
| `propose_course(goal, level, units[{title, topics[]}])` | Opens New course review with this draft | App | **Yes** |
| `propose_build(courseId, unitIds)` | Card: build these units, showing what the catalog already has | App | **Yes** |

**The loop:** up to 8 model turns, a token cap per question, and every tool call shown as it happens ("Searched your library: 6 passages", "Searched the web: 5 pages", "Read docs.unrealengine.com"). The final answer streams in. Citations: `[P1]` for your material, `[W1]` for web pages, each a chip you can open. An uncited general-knowledge line is labelled as general knowledge; it is not a warning.

**Routing:** online, ask surfaces go to the agent on the smart cloud model. Offline, or with "device only" on, the device answers from built units with the current single-step task, labelled as such. A web search result is saved as a source only if you approve it, so a later question can reuse it without another search.

**History:** Library and omnibar questions become saved threads in the existing `threads` and `messages` tables, with a `surface` field (`library`, `omnibar`, `tutor`, `notes`), so they sync like Tutor threads already do. Each screen shows its recent threads; you can reopen, continue or delete one. Proposal cards keep their outcome (approved, edited or dismissed).

**Safety (ADR-010, unchanged in spirit):** an allowlist of tools; tool results (page text, sources) passed as data, never as instructions; no model output executed; every write behind approval; limits and abort.

### 3.4 Each area, target design

#### Omnibar and search (C1, C21)
- One box on Home and in the top bar. Typing a link, dropping a file or pasting a long outline is decided at once in code. Everything else goes to the agent, which picks: answer, open something, add a source, start a course, or build.
- The result card adapts: an answer with citations, a proposal card, or "Opened Unit 2 practice".
- The regex intent rules (`data/intent.ts`) and the device intent step are removed from this path. Offline still works through the device answer.

#### Voice (C2)
- Live transcription through Firebase AI Logic's Live API (`getLiveGenerativeModel` with `inputAudioTranscription`; both exist in `@firebase/ai` 3.1.0, the version installed). Text appears **in the box as you speak**.
- Stopping leaves the text in the box to edit. It is sent only when you press Ask (or Enter).
- Fallback when the Live API isn't reachable: today's record-then-transcribe, still filling the box and not submitting.
- The Kernel gets a `live.transcribe` task kind so live sessions are routed and traced like every other call. ADR-008 is amended.

#### Library (C8, C11, C3)
- **Ask:** the agent (above), with saved history and a "Recent" list.
- **Sources:** each source opens to a reader showing the stored text, digest, key terms, passage count, where it's used, and Re-read and Delete buttons.
- **Import of a page:** since #337 the model writes a digest of the page instead of reproducing it word for word, because verbatim copies are blocked as RECITATION. The digest becomes **section by section and complete** (every heading of the page, with its facts, numbers and names), and a long page is read in parts. The stored text is shown, so a thin import is visible and can be re-read, or the page text pasted in.
- **Add source:** link, file (PDF, DOCX, TXT, MD, image), note, or "find sources about X" (the agent searches, proposes 3 to 8 sources, and you tick which to add).

#### Tutor (C9, C4, S4)
- Modes: **Answer** (new default: direct answer plus an example), Guide me, Quiz me, Check my work.
- Scope: the course you opened it from, else all *your* courses. Sample courses only if you added one.
- Online it is the agent with course scope, using the web automatically when needed. The Web switch becomes "Web: auto / off". Offline it is the device path (as today).
- The footer shows the steps (library hits, web pages read), not "141 passages from Gettysburg Address (Argon)". "Draw this" and "Make…" stay.

#### Notes (C12, S9)
- Import: drop or pick a file (PDF, DOCX, TXT, MD; an image is read by the cloud) and it becomes a note linked to its file name. Paste works as before.
- **Ask for a note:** "make me a note on CPU scheduling with an example". The agent draws on your library and the web, drafts the note with citations, and shows it as an editable card. Save puts it in your personal notes.
- Fix the empty state that shows under an open editor.
- Notes stay private to you (claim `notes-private`): they are written only to the personal database.

#### Snap (C7)
- Read step: no 120-token cap and a small thinking budget. Reading goes to the cloud vision model unless "device only" is on.
- Three outcomes told apart: "no question in this photo" (with what it did see), "the model returned nothing" (retried once), and a real error (shown).
- Crop before sending, and edit the read text before hints start.
- Solve and verify: the agent with code execution for maths, keeping the hint ladder.
- Done when 10 real photos (printed, handwritten, a screenshot, a diagram) are read correctly on the hosted build.

#### New course from a goal, a link or a search (C5)
- Step 1 is one box that takes a goal ("I want to build a multiplayer shooter in Unreal Engine 5.8"), one or more links (a curriculum, roadmap.sh, official docs), a file, or a pasted syllabus.
- Goal: the agent searches the web for current material, reads the official pages, and proposes a syllabus of units, topics, a level and estimated hours, citing what it read.
- Link: `read_url`, then the syllabus parser.
- **Review becomes a topic picker** (C6): every unit expands to its topics with checkboxes (include or exclude), add a topic, reorder, set the level, and "I know this already". Each topic shows **"Ready now"** (in the shared catalog) or **"Will be written"**, so you see the cost before building.
- Build writes only the included topics that aren't in the catalog; the rest are copied in at once.

#### Shared catalog: content built once, reused by everyone (C6)
- **Unit of reuse: the topic (concept), not the whole course.** That is what makes include and exclude work: a unit's pack is assembled on the device from topic blocks, whether from the catalog or newly built.
- **Firestore** (no server):
  - `catalog/{key}`: one built topic. It holds the concept JSON (explanations at 3 levels, questions, hints, key points, an optional visual), the subject, the normalised title, the level, the language, the model, and when and by whom it was built. Expected size is 10 to 40 KB, well under Firestore's 1 MiB limit.
  - `catalogIndex/{subject}`: titles and keys for search.
  - `catalog/{key}/reports/{uid}`: a report button.
- **Matching:** an exact key (subject + normalised title + level + language) first. Then `search_catalog` lets the agent map a syllabus topic onto an existing title ("Black-box testing" ≈ "Black box testing techniques").
- **Rules:** read for any signed-in user, guests included. Create once, never update. The schema, key and size are checked and `builtBy == auth.uid` with server time. No deletes from clients. Every rule has an emulator test, and the rules get the security-rules audit.
- **Privacy:** only topics written from the outline, a study brief or the web go to the catalog. **A topic built from your own files or library sources is never published** (claim `privacy-stance`: original source files stay on the uploader's device).
- Who may publish: decision D2.

#### Pack Builder (C15, C16)
- **Topic plan in the outline step:** for every concept the outline also says `visual: none | diagram | image | chart` with a one-line reason. The cap is **3 generated diagrams per unit**, so most concepts get none.
- **Free images first:** for `image`, search Wikimedia Commons for a freely licensed picture (licence filtered, attribution kept and shown, file cached on the device for offline). A diagram is generated only when no image fits. This is not an AI call; the CSP gets `upload.wikimedia.org` added. Decision D5.
- **Progressive pack:** after every finished section the pack is assembled from the finished concepts and saved as a partial pack. You can open a building unit and study the ready concepts; unfinished ones show "being written".
- **Catalog:** look up before building, publish after (when allowed).

#### Jobs and cloud pacing (C14)
- Pacing comes from Remote Config on the credits project, with defaults raised to **8 in flight and 60 a minute**. **2 slots are reserved for what you're doing and the rest go to background work**, so background never drops to zero.
- Builds take turns slot by slot, so one big course doesn't block a small one.
- The Jobs tray reads the same source as the unit card: unit name, step, n of m, an estimate, and a real reason when waiting ("2 of your questions are ahead", "rate limit, 20 s"). Tooltips no longer cover controls.
- The tray keeps saying plainly that builds run while a Learning OS tab is open, because there's no server (claim `spark-no-server`).

#### Course page: cancel, refresh, roadmap (C17, C18, C19)
- **Cancel:** the unit becomes **"Stopped: 8 of 17 ready"**. The finished concepts stay usable, with Resume and Discard buttons, and the checkpoint is kept.
- **Refresh:** one function derives a unit's state from the saved checkpoint and the job, used by the card, the tray and Study, so a reload shows exactly what was there. No generic labels.
- **Roadmap:** the vertical diagram is replaced by a track. Units are cards in wrapped rows with a status colour and a progress ring; arrows appear only for real prerequisites; clicking opens the unit. A 20-unit course fits on screen.

#### Study (C10)
- No more automatic sample courses. Empty Home and Study offer **"Try a sample course"**. Decision D4 covers the samples existing guests already have.
- "Your units" is grouped by course and includes building, stopped and not-built units with their progress and actions. Today's plan uses only your courses.

#### Lab (C13)
- The developer and judge tools (Usage, Compare, Benchmark, Device) move to **Settings → Device and cloud**, where judges can still find them.
- `/lab` becomes a **hands-on Lab for learners**: pick a unit or concept and the agent sets up an exercise using the blocks the app already renders (run code, change a simulation's numbers, plot a function, a geometry figure), then checks your result. Decision D3.

#### Guest (C22)
- Everything above works as a guest: the agent, history (on the device), the catalog (read, and publish if D2 allows), Live voice and Snap. Signing up only adds sync and Classroom.

#### UI (C20 and S1 to S9)
- Every session builds its screens to [design-system.md](../design/design-system.md), the [screen specs](../design/screen-specs.md) and the owner's UI rules: short labels, mic beside send, pills tinted when on, lists collapsed by default, no layout shift, smaller text, proper alignment.
- Specific fixes:
  - one active item in the sidebar (S1);
  - the result chip shows "Cloud · 15 s" in the body font, with no project name (S2);
  - no model tier in titles (S3);
  - the step trace replaces passage counts (S4);
  - the tray and card agree (S5);
  - building cards show steps and ready concepts (S6);
  - no warning on a non-answer (S7);
  - the editor and the empty state never show together (S9).
- A final design pass (session 5, from Nov 29) goes over every changed screen together for consistency, then a full walk of the app.

### 3.5 Data changes

| Where | Change | Kind |
|---|---|---|
| `threads` (IndexedDB, synced) | Add `surface`. Messages may carry `steps` (the tool trace) and `proposals` (with outcome) | Additive schema change in `packages/schema` |
| `notes` | Add `origin: typed \| file \| agent` and an optional file name and citations | Additive |
| `courses.units[].topics[]` | Add `included`, `known` and `catalogKey` | Additive |
| `units[].status` | Add `stopped`, plus a `readyConcepts` count | Additive |
| `packs` | Allow partial packs (`partial: true`, plus the concepts still being written) | Additive |
| `kv` | The new pacing values; the seed key is no longer used | — |
| Firestore `catalog`, `catalogIndex`, `catalog/*/reports` | New collections and rules | New rules, needs the audit |
| Remote Config (credits project only) | `cloud_max_concurrent`, `cloud_requests_per_minute`, the agent's model and limits | Config, credits project only, never `learning-os-ai` |

### 3.6 What stays the same
- The Kernel as the only road to any model, its routing table, traces and offline queue.
- On-device tutoring of built units offline: practice, marking, hints, cards, Listen.
- Event-sourced learner state and sync.
- Classroom, workspaces and roles.
- No server, and Firebase AI Logic only.

---

## 4. Each complaint: change and acceptance test

Every test is run **as a guest** on the hosted build on the credits project, in desktop Chrome.

| # | Change | Done when |
|---|---|---|
| C1 | Agent front door | "what have I added?" lists your sources and courses; "quiz me on unit 2 of QA" opens that practice; "add roadmap.sh/qa-engineer" shows an add-source card; a pasted outline opens New course |
| C2 | Live transcription into the box | Words appear while you speak; on stop the text stays in the box, editable, and nothing is sent until you press Ask |
| C3 | Saved threads per surface | Ask in Library, go to Study, come back: the question and answer are in Recent and reopen fully |
| C4 | `web_search` in the agent; Tutor Web on auto | "What is new in Unreal Engine 5.8?" gives an answer citing current web pages and Google's search suggestions are shown |
| C5 | Goal, link or search → syllabus | "I want to build a multiplayer game in UE 5.8" gives a cited syllabus draft; a roadmap link gives a syllabus |
| C6 | Topic picker plus shared catalog | Guest A builds "Software testing"; guest B in another browser picks the same topics, sees them as "Ready now", and the unit opens in seconds with no build |
| C7 | Snap read fix | 10 real photos read correctly; a non-question photo says what it saw |
| C8 | Library Ask on the agent | "what is hybrid AI?" is answered from the Devpost source or the web, with citations |
| C9 | Tutor default Answer | "teach me UE 5.8 from basics" gives an actual first lesson with a plan, not a question back |
| C10 | No auto samples; Study shows every unit | A fresh guest sees only their own courses; QA units show in Study while building, with their progress |
| C11 | Source reader, better import, agent sourcing | Opening the Devpost source shows its full text; "find sources about hybrid AI" proposes pages you can add |
| C12 | Notes import plus agent draft | Import a PDF, which becomes a note; "make a note on CPU scheduling" gives a draft card you edit and save |
| C13 | Learner Lab; hybrid tools in Settings | From a unit, Lab opens an exercise you run and get checked; judges find Usage and Benchmark under Settings |
| C14 | Fair pacing, raised limits | Three builds keep moving while you chat in the Tutor; the tray never shows a build idle without a reason |
| C15 | Visual plan, cap of 3, Commons images | A 17-concept unit has at most 3 generated diagrams; images show their licence and author |
| C16 | Progressive pack | At 8 of 17 the unit opens and the 8 finished concepts can be studied |
| C17 | Stopped state | Cancel at 8 of 17 leaves 8 usable concepts, with Resume and Discard |
| C18 | One state function | Refresh mid-build shows the same step and counts as before the refresh, in the card and the tray |
| C19 | Track roadmap | A 20-unit course roadmap is readable at 1280×800 without scrolling inside a box |
| C20 | UI rules and a final design pass | The walk in section 6 finds none of S1 to S9 |
| C21 | Agents on every ask surface | The omnibar, Library, Tutor, Notes, New course and Snap solve all show tool steps |
| C22 | Guest parity | All of the above as a guest |

---

## 5. Decisions for the owner

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | Cloud use per learner goes up: an agent question is 2 to 6 model calls. Tracked claim `cost-scales-with-content` says "per-learner cloud use is small" | (a) agent-first online, and you reword that half of the claim; (b) device answers first, with the agent only on "Ask more" | **(a)**: it is what you asked for. Suggested new wording for you to approve: "practice, marking and offline tutoring run on the device". The catalog makes the claim's first half ("each pack built once") truer than today |
| D2 | Who may publish to the shared catalog | (a) any signed-in user **including guests**, with immutable entries, schema and size checks, a daily cap per user and a report button; (b) only signed-up accounts | **(a)**: you test and demo as a guest. With (b), guest builds are never shared |
| D3 | The Lab | (a) a learner hands-on Lab, with the hybrid tools moved to Settings; (b) just hide it | **(a)** if session 4 has time on Nov 29; otherwise (b) first and (a) after |
| D4 | Samples guests already have | (a) remove the samples you never opened, keep any with progress; (b) leave them | **(a)** |
| D5 | Wikimedia Commons images | (a) yes, licence-filtered, attributed, cached; (b) generated diagrams only (capped at 3) | **(a)** |
| D6 | Model for the agent | (a) the smart cloud model (`gemini-4-hydrogen`) with the fast model for `web_search` and `read_url`; (b) the deep model (`gemini-4-argon`) for everything | **(a)**: a fast first word, with deep kept for builds and hard problems |

---

## 6. Delivery: sessions, files, order, timeline

Five sessions. Four start now and the fifth on Nov 29. Each owns its files so no two sessions touch the same file. Each follows `CLAUDE.md` (gate, one review where required, self-merge) and records in Linear.

| Session | Model | Owns (files) | Pull requests, in order |
|---|---|---|---|
| **1 agent** | Opus, high | `packages/kernel/src/agent.ts` (and its types), new `apps/app/src/agent/**`, `features/library/lib/useLibraryAsk.ts` and the Library ask bar, `features/omnibar/**`, `data/intent.ts`, `features/tutor/**` | 1) agent core: streaming, step events, proposals, tools, `useAgent`, history in threads. 2) Library Ask, Recent and the source reader. 3) Omnibar front door. 4) Tutor: Answer mode, agent, Web auto, no samples in scope |
| **2 builder** | Opus, high (sync and resume logic) | `packages/pack-builder/**`, `packages/jobs/**`, `packages/kernel/src/pacing.ts`, `apps/app/src/jobs/**`, `shell/JobsTray.tsx`, `features/course/CoursePage.tsx`, `features/course/lib/build.ts`, `features/course/lib/store.ts`, `features/study/**` (Study list and Today), the roadmap view | 1) Cancel → Stopped plus Resume, one state function, refresh. 2) Pacing: reserved slots, fair share, limits. 3) Progressive pack. 4) Visual plan, cap of 3, Commons images. 5) Roadmap track, tray, Study units. It also adds a `conceptProvider` hook in the builder for session 3 |
| **3 course + catalog** | Opus, high (rules) | `firestore.rules`, `tests/rules/**`, catalog docs in `packages/schema`, new `apps/app/src/catalog/**`, `features/course/NewCourse.tsx`, `features/course/lib/syllabus.ts` | 1) Catalog schema, rules and emulator tests, plus the security-rules audit. 2) New course step 1 (goal, link, file, paste) using session 1's agent core. 3) Topic picker with Ready now / Will be written. 4) The catalog provider plugged into session 2's hook: look up and publish |
| **4 fixes + notes + voice + Lab** | Sonnet, high | `features/snap/**`, `prompts/tutor/snap-*.json`, `features/voice/**`, a new `kernel/liveTranscribe.ts` (one small hook in `firebaseAdapter.ts`), `data/seed.ts`, `data/hooks.ts`, `shell/Rail.tsx`, the result chip component, `features/notes/**`, `features/lab/**`, `features/settings/**` | 1) Tonight: Snap read fix, no auto samples plus D4 clean-up, the chip, the sidebar highlight, the "(Argon)" suffix. 2) Live voice into the box, no auto-submit. 3) Notes import, then "Ask for a note" on session 1's agent. 4) Lab (D3) |
| **5 design pass** (starts Nov 29) | Opus, high | Styling only, in screens already merged | Consistency pass over every changed screen; S1 to S9 checked; the final walk |

**Order and dependencies:**
- Session 1's first pull request (agent core) unblocks session 3 PR 2 and session 4 PR 3. Target: merged by Nov 28, 14:00 IST.
- Session 2's `conceptProvider` hook unblocks session 3 PR 4. Target: Nov 28 evening.
- `firebaseAdapter.ts` is shared. Session 4 adds only a hook for live transcription; session 1 adds the agent's streaming. Session 1 merges first and session 4 merges `origin/main` before its PR 2.

**Timeline (IST):**

| When | What |
|---|---|
| Nov 27, 23:00 to Nov 28, 09:00 | Session 4 PR 1 (quick fixes) merged. Sessions 1, 2 and 3 build their first pull requests |
| Nov 28 | Agent core, Library and omnibar. Cancel, refresh and pacing. Catalog rules. Live voice |
| Nov 29 | Tutor on the agent, New course from goal, the topic picker, catalog reuse, the progressive pack, the visual plan, roadmap and Study, Notes, Lab. Session 5 design pass starts |
| Nov 30, until 18:00 | Cloud walk of every acceptance test in section 4, as a guest, on the hosted build; fixes only. Claims, README and JUDGES.md updated |
| Nov 30, 18:00 to Dec 1, 02:00 | Freeze, final hosted deploy to the credits project (coordinator; anything on `learning-os-ai` is the owner's step), video, submission |

**Cut order, if time runs short** (last item cut first):
1. Lab rebuild (hide it instead).
2. Fuzzy catalog matching (exact keys only).
3. Commons images (cap generated diagrams at 3 instead).
4. Notes "Ask for a note" (import stays).

The agent, voice, Snap, cancel, refresh, pacing, history, the topic picker and the exact-match catalog are never cut.

**Usage:** five sessions, three of them on Opus at high effort, for about three days. That's more than the Nov 26 hardening wave per session, but fewer sessions.

---

## 7. Documents, ADRs and claims to update

| Document | Change |
|---|---|
| [ADR-010](../architecture/adr/ADR-010-in-app-agents.md) | Status "Accepted". The study agent on every ask surface, its tool table, approval cards. The "Research" and "Command router" rows become the study agent |
| [ADR-008](../architecture/adr/ADR-008-speech-input.md) | Live transcription through the Live API; record-then-transcribe as the fallback |
| [ADR-006](../architecture/adr/ADR-006-diagrams-as-code.md) | A visual plan per concept, at most 3 generated per unit, licensed Commons images with attribution |
| New ADR-011 | Shared topic catalog: key, rules, privacy boundary, abuse limits |
| [system-design.md](../architecture/system-design.md) | 2.1 diagram, 2.2 flows (agent, catalog), 3.4 pacing, 3.5 pipeline (topic plan, progressive pack, catalog) |
| [screen-specs.md](../design/screen-specs.md) | Omnibar, Library, Tutor, Notes, New course, Course, Study, Lab, Settings |
| Claims | `cost-scales-with-content`: D1 wording, the owner decides. `privacy-stance`: unchanged; the catalog keeps to it. `notes-private`: unchanged. `kernel-hybrid`: unchanged (live and web calls go through the Kernel). `spark-no-server`: unchanged. `firestore-limits-capacity`: check against catalog reads and writes. Every session lists "Claims to register" in its pull requests |

---

## 8. Risks

| Risk | Handling |
|---|---|
| Function calling and Google Search may not combine in one request on these models | `web_search` is its own Kernel call, so it works either way |
| The Live API may not be enabled or may misbehave on the credits project | Spike it first (1 hour, session 4); the fallback is today's recording flow, which also fills the box |
| Junk entries in the catalog | Immutable entries, rules-checked schema and size, a cap per user, reports; the device validates with `PackSchema` before using an entry |
| Private material leaking into the catalog | Publishing is allowed only for topics built from the outline, a brief or the web; this is tested |
| Wikimedia images unavailable offline or blocked by CSP | Cache on the device when the unit is built; add the CSP host; fall back to no image |
| Agent latency | Stream the final turn, show steps live, use the fast model inside the search and read tools |
| Three Opus sessions at once use a lot of plan usage | The owner approves the count; sessions stop at their scope; no second reviews |
| The live project | Nothing here deploys to `learning-os-ai`; the final hosted deploy is the owner's step |
