# Product and UX spec: Learning OS, AI-forward

**Date:** 2026-11-23 · **Status:** proposal for owner decision
**Related:** [review.md](review.md) · [design-direction.md](design-direction.md) · [architecture.md](architecture.md) · [build-plan.md](build-plan.md)

## 1. What changes, in one paragraph

Today the product is a desk with tools; the AI hides inside tasks. The new product is **a study partner you talk to or hand things to**. One entry, "Ask or add anything", sits at the centre of the first screen. You type, speak, paste a syllabus, paste a link, drop a PDF, or ask a question about everything you have saved. The Kernel decides where each step runs and the screen shows it, live. Courses, packs, cards and plans are what the AI produces for you in the background; the study loop is what you do with them.

**Principle replacing "a desk, not a chatbot":** *"One entry, visible routing, AI that does the work."*
1. **One entry.** Anything you want to do starts in the same bar. You never choose an app first.
2. **Visible routing.** Every AI result and every running job says where it ran (this device, the cloud, or waiting) and why. A persistent route control is on every screen. It is the product's signature, not a debug drawer.
3. **AI does the work, you stay in charge.** The AI proposes (an outline, a plan, a quiz); you confirm with one tap and can edit. Nothing is built or sent to the cloud without the choice being visible.
4. **Cited or it did not happen.** Answers about your material carry citations that open the passage. Web answers carry sources.
5. **Quiet where it matters.** Study screens stay calm and keyboard-first (hint ladders, grading, review). The new energy goes to the front door, the jobs, and the routing.

Keep from the old principles: hints never leak answers; learner data stays on the device first; accessibility to WCAG 2.1 AA; no outside AI call, ever.

## 2. Information architecture

### 2.1 Destinations (five, the same on desktop and phone)

| Destination | What it is | Replaces |
|---|---|---|
| **Home** | The omnibar ("Ask or add anything"), what to do now, running jobs, suggestions | Today empty state, Welcome, onboarding landing |
| **Library** | Two tabs: **Courses** (course → units → packs) and **Sources** (files, web pages, captures, notes). Library-wide search and ask live here | Library, Notes, Research results, pack list |
| **Study** | Today's queue, then Learn, Practice, Cards, Map, Listen as modes of one queue. Progress and plan live here | Today, pack sub-routes, Progress, Planner |
| **Classroom** | Teachers only (and learners who joined one): share a course, assign, tests, class insights. Hidden until the user creates or joins a class | Batches, Assignments, Tests, Insights, Members, invites |
| **Tutor** (a tab on every course, plus the ⌘K or mic overlay for "everything") | Subject-specific chat: Socratic, explain, quiz me, check my work; grounded in that course's material, optional web search, citations, per-message device or cloud (§3.12) | AskPanel, Research as a destination, palette |

Always on screen: the **route control** (device or cloud, speed, allowance), the **jobs tray** (running and finished background work), and the account menu. Settings has one page for **This device and cloud** (§3.8) and one for the account.

Workspaces, roles, plans, policy and usage-by-member become the **Classroom admin** inside Classroom. A solo learner never sees the word "workspace" (the Personal workspace still exists in the data, invisibly).

### 2.2 Navigation
- **Desktop:** a slim left rail (Home, Library, Study, Classroom) with icons and labels, a top bar holding the omnibar trigger, the route control and the jobs tray. ⌘K or `/` focuses the omnibar from anywhere.
- **Phone:** a bottom bar with four items and a centre **mic/plus button** that opens the omnibar with voice ready. Sheets, not new pages, for jobs and routing detail.
- **Depth rule:** nothing is more than two taps from Home. Study modes are a segmented control inside the queue, not routes to hunt for.
- **Shared-element transitions** (View Transitions API) carry a card to its page, so the user always sees where they went.

## 3. Key flows

For every flow: **what runs where, and why.** "Device" = Gemma 4 on this device through Firebase AI Logic hybrid mode. "Cloud" = Gemini through Firebase AI Logic. "Worker" = a Web Worker for plain computation (no model call; see [architecture.md](architecture.md) for why). "Runner" = the app's in-page job runner (leader tab).

### 3.1 Home: Ask or add anything

```
[ Ask a question, paste a syllabus or a link, drop a file …   🎤  ➕ ]   [● On this device · fast]
```

Below the bar:
- **Now:** one card for what to do next (continue the unit, review 12 due cards, or "Add your first course"), generated from the learner model.
- **Running:** jobs in progress with live progress (see 3.2).
- **Suggested:** up to three AI suggestions ("Your Operating Systems exam is in 9 days: build a revision quiz?"), written on the device in the background.
- First run: a **sample course seeded for engineering students** (Data Structures and Algorithms, built ahead of time with the paid models) so the first three minutes are never empty.

**Intent routing.** The bar classifies what you entered; one step, then a preview you confirm:

| You enter | Detected as | Goes to |
|---|---|---|
| A question | ask | Ask overlay, scope = everything |
| A URL | import | Import sheet (3.3) |
| A long structured text (weeks, units, topics) or a PDF | syllabus | Syllabus flow (3.2) |
| An image | snap | Snap and solve (existing) |
| "make me a quiz on …", "plan my week" | command | Study coach agent (existing agent tools) |
| A voice recording | any of the above after transcription | as above |

- **Runs:** classification on the device (`classify`, tiny output, already in `policy.ts`). Rules first (URL regex, file type, length and structure heuristics) so the common cases never need the model; the model decides only ambiguous text. Wrong guess costs one tap: the preview card has "Treat this as: Question / Syllabus / Note".
- **Why:** it is small, private and instant on any device that can run it; offline it falls back to the rules.

### 3.2 Syllabus to course (the owner's headline flow)

1. **Paste or upload.** Paste the whole semester, or drop a PDF or photo of a syllabus. (Voice works too: "I have these five courses this semester" is turned into text first.)
2. **Reading it** (animated, 5 to 20 s). Streaming outline appears row by row. **Runs:** pasted text under about 3,000 tokens: device with schema-constrained JSON (`syllabus.parse`); longer text, PDFs and photos: cloud (long context, multimodal). On invalid output the Kernel retries once, then moves to the cloud (existing escalation rule). **Why:** structure extraction is a one-off, needs large input, and a bad parse poisons everything after it, so it uses the strongest available path rather than the cheapest.
3. **Review the outline and the roadmap.** The result is a **term**: courses (e.g. Operating Systems, DBMS, Computer Networks), each with units, topics, weights, exam and assignment dates if present. A **roadmap** (an interactive React Flow graph of units and prerequisites, laid out in code and animated in as it is recognised) sits beside the list; clicking a node opens that unit. The user can rename, drag to reorder, merge or delete a unit, set the exam date, and both views stay in sync. Everything the model was unsure about is flagged ("No exam date found").
4. **Choose how to build it.** One card with three choices, each showing time and cost honestly:
   - **Cloud (recommended)**: fastest and best quality; uses today's cloud allowance.
   - **This device**: free and private; slower and lower quality ("quick packs"), needs this tab open, only on capable devices.
   - **Smart mix**: cloud for outline and long material, device for everything it can do (cards, quick quizzes).
   And a switch: **Build automatically in the background** (default on) versus "I'll choose unit by unit".
5. **Background generation.** Each unit becomes a pack through the jobs runner (3.9). The home Running list shows "Operating Systems · Unit 3 of 8 · cloud", a thin progress bar, and the unit becomes tappable the moment its first concepts exist. A notification (in-app toast, tab title badge, and a browser notification if permitted) says "Unit 3 is ready".
6. **Study order.** The plan ranks units by exam date and mastery; Study opens on the first ready unit.

- **Runs:** outline: device or cloud (above). Unit packs: cloud by default via the existing `pack.outline` / `pack.section` pipeline; device `pack.quick` when the user picks "This device" (short material only). Diagrams: cloud, optional. Search for extra material per unit: cloud with grounding, only if the user turns on "Enrich with the web".
- **Honest limits shown in the UI:** background means *while Learning OS is open in any tab*. On the free plan there is no server to continue when every tab is closed; the jobs tray says "Paused, will continue when you reopen" and resumes on the next visit. Cloud builds count against the user's daily allowance; the flow shows the estimate before it starts and pauses, rather than silently stopping, at the limit.

### 3.3 Import from the web

Entry: paste a URL into the omnibar, or ask "find me good material on B-trees" (search mode), or the Library's **Add source → From the web**.

- **A URL:** the cloud reads the page with URL context (Gemini, through Firebase AI Logic). The result is a **Source**: title, clean text split into passages, a 3-line digest. The user sees a preview with "Save to library", "Make a pack", "Ask about this".
- **A search:** the cloud runs Google Search grounding for the topic. The answer lists **sources** (title, site, snippet) and a written summary with inline citation marks. The user ticks the sources to keep; each kept source is fetched with URL context and stored. The mandatory Google Search suggestions entry point is shown with the results as the grounding terms require.
- **Runs:** cloud only (grounding and URL context are cloud tools; the device cannot browse). **Why:** this is exactly what the cloud is for; the UI labels it "Web · cloud". **Offline:** the request queues and the omnibar says "Saved for when you're online".
- **Privacy stated:** only the URL or query leaves the device for this step. Imported pages are public material. (Page capture from the extension is different, see 3.4.)
- **Implementation note:** grounding and URL context cannot be combined with a response schema in one call, so the flow is two steps: (1) grounded call returns text and `groundingMetadata`, (2) a structuring call (device when short, cloud otherwise) turns it into a Source. Details in [architecture.md](architecture.md).

### 3.4 Extension: capture this page

The extension gets a side panel with three actions on the current tab, only when the user asks:
- **Ask about this page** (chat in the panel).
- **Make a pack from this page** (or add to a course).
- **Save to library**.

Behaviour:
1. The user clicks the extension (or the keyboard shortcut). Chrome grants `activeTab` for that click only; the extension reads the page's text and structure (headings, main content, selection) with `chrome.scripting`. No always-on content script, no host permissions; the page is never read in the background.
2. The text is cleaned and split into passages in the panel. **Runs:** extraction and chunking in plain code; a BM25 index over the passages in the panel's memory; **ask** = retrieve top passages by BM25, rerank on the device, answer on the device if the prompt fits (about 6 passages), otherwise "Use the cloud for this?" (the existing explicit prompt). Answers carry citations that scroll the page to the passage (text-fragment links).
3. **Save / pack:** the page becomes a Source in an **inbox** held in the extension. The web app reads the inbox when it opens (the app's origin is allowed to message the extension; see architecture delta) and shows "3 captures waiting" on Home. The user chooses: add to Library, make a pack, add to a course. **Cloud steps happen in the web app, not in the extension**, because App Check does not work in an extension ([spikes.md](../validation/spikes.md) S3).
4. **Privacy:** page text stays on the device unless the user presses the cloud button, and the panel says so before any send. Pages the user was signed in to (mail, banking) are the user's call, so the first capture on a new site shows a one-line reminder, and the extension never reads a tab without a click.

### 3.5 Library-wide ask, with citations

1. **Index.** Every source, note, saved page and pack concept is split into passages (about 120 to 200 words, with stable ids) in IndexedDB. A BM25 index is built in a **worker** and updated incrementally when sources change; it never blocks the UI.
2. **Ask.** Scope chips (Everything, a course, one source) and a Web toggle ("also search the web"). Query to retrieval: BM25 top 30 in the worker, then **device rerank** (existing `rerank` task) down to 6, then answer.
3. **Answer.** **Device** if the prompt fits the device budget and the device is fast enough; **cloud** otherwise or when the user turns on Web. The model is told to cite passage ids; the app **validates** every citation against the passages it actually sent and drops or flags any that do not exist. Each citation chip opens the passage in context; hovering shows the quote.
4. **After the answer:** one-tap follow-ups the AI made up from the answer: "Quiz me on this", "Make flashcards", "Add to my notes", "Explain simpler", and **Compare** (run the same question the other way and show both answers and timings).
5. **Runs and why:** retrieval is plain computation plus a tiny device rerank (private, free, fast); answering prefers the device because the passages are the user's own material; the cloud is chosen when the question needs the web, many passages, or the device is slow.

### 3.6 Voice everywhere

- A **mic button** sits in the omnibar, in every text answer field, in notes and in Ask. Hold to talk or tap to start and stop. Live waveform while recording.
- **Runs:** audio is recorded in the page and transcribed by the Kernel's `transcribe` task. By default that is the **cloud** (Gemini audio input), because the browser's built-in speech recognition is not allowed in this project ([ADR-008](../architecture/adr/ADR-008-speech-input.md)). If the device model accepts audio in the Prompt API on this device, the Kernel uses it first (open question, validated in the build plan's spike). Either way the screen says which. After transcription, the **device** cleans it up (existing dictation clean-up).
- **Voice commands** go through the omnibar's intent step, so "make me a quiz on trees" works from anywhere.
- **Voice out:** Listen (existing TTS audio lessons) and "read this answer aloud" on any answer.
- **Offline:** if the device model cannot take audio, the mic is shown with "Needs the cloud" and queues the recording.

### 3.7 Study loop, re-placed

- **Study** opens on **Today's queue**: a short ordered list the AI builds from exam dates, mastery and what is due (existing `buildToday`, extended with courses). Each item opens a mode: **Learn** (explain, with Ask this passage), **Practice** (questions, hint ladder, rubric grading), **Cards** (spaced repetition), **Map**, **Listen**, **Teach-back**.
- **Ask about this** is a side sheet on every study screen: ask a question with the current concept as scope; the answer cites the pack and your sources.
- **Snap & Solve, ink and dictation** stay as input methods on Practice answers, and Snap also from the omnibar.
- **Runs:** unchanged from today (hints, grading and cards on the device; worked solutions, research and long answers in the cloud), now all shown by the route control.
- **Progress:** one screen inside Study with mastery per course and unit, streak, exam countdown, and "what changed this week", drawn from the learner model.

### 3.8 Device and cloud panel (first-class)

Always visible in the top bar as a **route control**: `● On this device · 1.8 s` or `☁ Cloud · 142 left today` or `◌ Offline · queued 2`. It animates while a call runs (the dot moves along a short path between "device" and "cloud" and settles on the winner).

Click or tap opens a **sheet** with:
- **Now:** the last call, its task, route and reason in plain words ("Ran on this device because the answer is short and the device is fast. Would use the cloud if offline-capable? yes").
- **Preference:** Automatic (recommended), Prefer this device, Prefer the cloud. Per-task overrides stay in an Advanced section (existing `overrides.ts`).
- **This device:** model state (Not set up, Downloading 62%, Ready), measured speed, the one-click **Set up offline tutoring** that downloads the model with progress.
- **Cloud allowance:** today's calls and tokens, the limit and when it resets, and the **estimated cost saved by running on the device** (existing share meter).
- **Trace list:** the last 20 calls with task, route, latency, tokens and why, each with **Run again the other way**.

The same chip, smaller, appears on every AI result ("Device · 1.2 s · private").

### 3.9 Jobs tray

A button with a count and a tiny ring. The sheet lists jobs: course outline, unit packs, web imports, index builds, audio lessons. Each has state (queued, running, done, failed, paused), where it runs, progress, **Pause, Cancel, Retry** and a link to the result. Failures say what to do ("Cloud allowance reached; resumes at 5:30 AM, or run on this device"). Finished jobs produce a toast and remain 24 hours.

### 3.10 Teacher flow, re-placed (Classroom)

- **Create a class** from any course: "Share as a class" produces an invite link and QR code (existing join-by-link rules). One course, one class by default; no workspaces to configure.
- **Assign**: choose units and a due date; each learner's Study queue shows them.
- **Insights**: class mastery per unit and learner, weak concepts, and **"Build a remedial pack"** (existing). Tests (build, take, mark) stay as designed.
- **Admin** (members, policy, usage, plan) is a page inside Classroom for owners and admins.
- **Runs:** unchanged. Teacher-side generation uses the same jobs runner.
- Teacher-visible data stays limited to progress summaries; notes stay private ([claim notes-private](../../PLAN.md)).

### 3.11 Onboarding

No wizard. Sign-in is optional first (guest works). The first screen is Home with the seeded sample course and the omnibar. Two inline prompts replace the 575-line onboarding: **Set up offline tutoring** (in the route sheet, one button) and **Add your first course** (the syllabus card). Goal and daily minutes are asked the first time the plan is shown, inline.

### 3.12 Course tutor chat (first-class)

One tutor per course (and one for "Everything"). It lives as the **Tutor** tab of a course and as the ⌘K overlay. It is the main place the learner *learns with the AI*; research is a tool it can use, not a destination.

**Modes** (a segmented control above the composer; the tutor may also suggest a switch):
- **Guide me (Socratic, the default for a new concept).** The tutor asks a short question back, gives one hint at a time, and reveals the answer only after an attempt or "show me". The same never-leak-the-answer rule as hint ladders.
- **Explain.** A direct explanation with an example, at the level the learner picks (simple, standard, deep), with "Explain simpler" and "Show a worked example".
- **Quiz me.** Asks questions from the course's weak concepts, grades the reply against the pack's rubric, then moves on (adaptive: more of what is weak, interleaved with what is due).
- **Check my work.** The learner pastes, types, speaks or photographs their working; the tutor marks it step by step and points at the first wrong step.

**Grounding.** The scope chips show what the tutor can see: **This course** (default), **Pinned sources** (optional extra docs the learner indexes into this course: a PDF, a page, notes) and **Web** (a switch, off by default, "Search the web for this"). When Web is on the cloud uses Google Search grounding and the answer shows sources and the required Search suggestions entry point. Every claim about course material carries a citation chip that opens the passage; unverifiable citations are dropped (§3.5).

**Where each message runs (shown on the message):**
- **Device (Gemma 4):** short turns in Guide, Quiz and Check modes and simple Explain. The prompt is built within the device budget (about 6K input tokens): the system prompt and mode, a **compacted history** (a rolling summary plus the last two turns), and the **top retrieved passages** (BM25, device rerank). A thread that outgrows the budget is summarised on the device and keeps going.
- **Cloud (Gemini):** Web on; long threads; photos of long working; "explain with everything in the course". With a large context the cloud may skip retrieval entirely and be given the whole course (the pack and its pinned sources), which is more accurate for broad questions. The Kernel picks the shape per message: **retrieve** (device) or **whole course** (cloud).
- **Why shown:** each message carries the route chip and the reason in plain words; "Run again the other way" is on every answer.

**Learning-first behaviours built into the tutor** (these matter more than any search feature):
1. Retrieval practice by default: it asks before telling.
2. Faded worked examples: a solution with steps removed progressively.
3. Teach-back: "Explain it to me" and the tutor checks it against the key points (existing).
4. Interleaving: quiz mixes the current unit with due older units.
5. Targets weak concepts: every Quiz me and Check my work turn writes learner-model events, so the next turn picks weaker concepts.
6. One-tap conversion: any answer becomes flashcards, a short quiz, a concept map or an audio overview.

**Voice tutor.** A "Talk" button starts a spoken conversation. Preferred path: the Gemini **Live API** through Firebase AI Logic's web SDK (`getLiveGenerativeModel`), cloud only and labelled as such. This needs verification on the project (model availability, Spark limits, App Check and a microphone permission on the hosted origin), so it is a spike in the build plan with a fallback: record, transcribe (cloud), answer (device or cloud), speak (TTS). Either way the tutor stays in the current mode.

**Audio overview.** "Make an audio overview" turns a unit or a thread into a two-voice discussion (existing multi-speaker TTS, cloud) with a transcript and chapter marks; cached for offline.

## 3.13 Learning-first priorities

Where the AI effort goes, in order, because these improve learning:
1. **Tutor with Guide me** (3.12) and **hint ladders** (existing).
2. **Spaced repetition and active recall from anything**: cards generated from any answer, source, page or course unit on the device; the learner model schedules them (existing, extended).
3. **Adaptive practice** that targets weak concepts and interleaves units.
4. **Worked examples with faded steps** and **teach-back**.
5. **Audio overviews** and the **voice tutor**.
6. **Concept maps and mind maps** from a unit or thread (existing concept map, extended).
7. **Progress the learner can feel**: mastery rings per unit, exam countdown, "this week you moved Process Scheduling from 35% to 70%".
Research (web import, grounded search) supports these: it feeds the library and the tutor's Web switch, and no longer has its own navigation entry.

### 3.14 Live visuals in answers and packs

Anywhere the AI explains something, it can **draw it** instead of describing it. The model returns a validated **visual block** and the app renders it live: a flowchart of how a process scheduler works, a roadmap of the semester, a concept or mind map, a chart of the learner's progress, a plotted function with the maths in KaTeX, a table comparing two protocols, a worked example whose steps fade as the learner improves, a code block with a **Run** button (user-initiated, sandboxed) for CS students, or a small simulation (sorting, graph search, projectile, pendulum). Blocks are interactive where it helps (drag nodes, hover points, step through) and can be converted: "Make cards from this", "Quiz me on this", "Save to my course".
- **Runs:** small blocks on the device (Gemma 4 returns constrained JSON); large or correctness-critical ones in the cloud (semester roadmaps, many-node graphs, verified plots, runnable programs). The block's footer shows the route like any result.
- **Safety:** the model returns data, never script or HTML; every block is validated against one schema and drawn by our components. Catalogue, caps and schema: [design-direction.md §11](design-direction.md#11-visual-block-catalogue-and-schema); the safety model: [architecture.md §8](architecture.md#8-visual-blocks-render-ai-output-safely).
- **Used in:** the tutor (3.12), unit packs (a diagram per concept), the course roadmap (3.2), Progress, Map and the teacher's class insights.

## 4. Screens (what the mockups show)

The Design artifact has these boards (see [design-direction.md](design-direction.md)): Home, Syllabus to course (with the roadmap), Course view, Study (Learn and Practice), Course tutor with live visuals and citations, Audio overview, Extension side panel, Teacher dashboard, Device and cloud panel.

## 5. What gets cut from the visible product

Hidden or removed from the main IA, kept in code only if cheap: Hybrid Lab and Kernel lab (dev routes), Planner as a separate app (merged into Study), Notes as a separate app (a Source type in Library), Usage page (inside the route sheet), live rooms (only if time), Android.

## 6. Success criteria for the first 3 minutes

A judge who has never seen the app can, in order: (1) see the AI front door and the route control within 5 seconds; (2) paste a syllabus and see a course appear row by row within 30 seconds; (3) watch two units build in the background with live routing; (4) ask a question across everything and get cited sources; (5) open the extension on a web page and ask about it; (6) see the device-or-cloud decision explained at least three times without opening any menu. Anything that blocks one of these is cut last.

## 7. Claims this spec touches

See "Claims affected" in [build-plan.md](build-plan.md). None is changed by this document; the owner decides.
