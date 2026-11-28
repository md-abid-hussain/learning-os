# Learning OS: Product & Build Plan (#BuildHybridAI 2026)

> **AI tutoring whose cost grows mainly with your course material, not with your student count.**
> The cloud prepares each piece of content once. Capable devices then tutor for free and offline; other devices use the cloud automatically.

Working name: **Learning OS** (final name TBD: candidates Syllabi, Lumen, Kernel, PackLearn).
Detailed design: [docs/](docs/README.md) (system design, ADRs, testing strategy, design system). Where this plan and those documents differ, the documents win.
Deadline: **Mon Nov 30, 2:00 PM PT = Tue Dec 1, 3:30 AM IST**. Feature freeze: **Nov 27**. Final freeze: **Nov 30, 8:00 PM IST**.
Quota account (paid models) active **~Nov 20–24**. All paid-model work is front-loaded into that window.

---

## 1. The startup

### Problem
- **Cost:** cloud AI tutoring costs grow with every student and every question. Coaching centres, tutors,
  schools and training teams can't offer unlimited AI help at their price points.
- **Privacy:** learners are often minors. Their mistakes, marks and weak topics are sensitive (COPPA/FERPA,
  GDPR, India DPDP). Institutions hesitate to send that data to a cloud chatbot.
- **Connectivity:** learners study on trains, in hostels, in low-bandwidth regions. Cloud-only tutors stop working.
- **Content:** generic AI tutors don't follow the institution's own syllabus, notes and question style.

### Insight: hybrid inference is the business model
| Work | Where | Cost behaviour |
|---|---|---|
| Turning a chapter/PDF/lecture into a structured **Learning Pack** | Cloud, **once per content item** | Shared across the whole batch |
| Hints, explanations, quizzes, answer grading, flashcards for each learner | **On-device** (Gemini Nano) | Free and offline |
| Doubts beyond the pack, research, voice practice, devices without a local model | Cloud, on demand | Small per learner; advisory limits per institution via Remote Config |

### Who uses it and who pays
| Persona | Role | Gets |
|---|---|---|
| **Institution admin** (coaching centre, school, company training lead) | **Buyer** | Seats, batches, budget caps, privacy settings, reports |
| **Teacher / tutor** | Content owner | Upload material → packs auto-built; assign; batch mastery dashboard |
| **Learner** (any level: school, exam prep, university, certifications, languages, workplace) | User | A full study system built from *their* course, working offline |
| **Independent learner** | Free plan user | Upload own books/notes; growth channel into institutions |

Bring-your-own-curriculum is what makes it level-agnostic and global: the material defines the level.

### Business model
- **B2B per active seat per month.** Low price is possible because most inference is on-device.
- **Free plan** for individuals (limited packs). Upgrade path: learner invites tutor → tutor's centre buys seats.
- **Moat:** pack format + learner model + institution distribution, with cost economics that cloud-first tools can't match.
- **Positioning:** NotebookLM, Quizlet and Khanmigo are cloud-first and individual-first. Learning OS is
  offline-first, cost-predictable, and sold to institutions.

---

## 2. Platforms & sequence

| Order | Surface | Notes |
|---|---|---|
| 1 | **Web app** (React + Vite) | One codebase, role-based: learner app + teacher/admin console. Firebase Hosting. |
| 1 | **Desktop app = installable PWA** | Same build installed from Chrome (Windows/macOS/Linux/ChromeOS): own window, file drop, offline cache, on-device Nano. Native desktop apps don't qualify. |
| 2 | **Chrome extension: "Learn anywhere"** | Highlight text on any page → explain / quiz me / add to my pack. Feeds the same library. |
| 3 | **Android app** (Kotlin + Compose, phone + tablet) | Learner app; share-sheet capture ("send this photo/text to Learning OS"). |
| Roadmap | iOS | Needs a Mac. Pack format and prompts are platform-neutral already. |

Device-specific constraints are set aside for now; the architecture handles them through the Kernel (§3).

---

## 3. OS architecture

```
┌──────────────────────────── Apps ─────────────────────────────┐
│ Pack Builder · Study Pack · Snap&Solve · Answer Check ·        │
│ Explain · Doubt Chat · Ink · Dictation · Listen · Research ·   │
│ Voice Viva · Planner · Capture · Console                       │
├──────────────────────────── OS services ──────────────────────┤
│ Kernel (inference scheduler)   Library (sources + packs)       │
│ Learner Model (mastery, local-first) Sync   Policy & Budget    │
├──────────────────────────── Platform ─────────────────────────┤
│ Firebase AI Logic (hybrid)  Firestore  Auth  App Check         │
│ Remote Config  Hosting  IndexedDB/OPFS cache                   │
└────────────────────────────────────────────────────────────────┘
```

### Kernel: the inference scheduler (`packages/kernel`)
Every AI call in every app goes through one function: `kernel.run(task)`. The Kernel decides where it runs from:
- **capability:** is the on-device model available/downloaded? does the task need tools, PDFs, audio, long output?
- **connectivity:** online / offline / metered
- **privacy class:** workspace policy can require on-device only for learner answers; the default allows cloud
- **size:** fits the on-device token budget? else chunk or go to cloud
- **budget:** institution's remaining cloud allowance (Remote Config + Firestore)

It returns the result plus a **trace**: where it ran, why, latency, and estimated cost saved. Traces power the
"where it ran" badge, the cost meter and the Hybrid Lab. Offline cloud tasks go into a **job queue** that runs on reconnect.

### Library
Sources (PDF, images, notes, URLs, lecture audio/video) → **Learning Packs** (versioned JSON, see §5) →
cached locally (IndexedDB/OPFS) for offline use and synced via Firestore.

### Learner Model (local-first, synced)
Per-concept mastery, error patterns, spaced-repetition state. Recorded as an append-only log of study events,
saved on the device first and synced to the learner's account, so several devices used offline merge cleanly.
Teachers of the workspace a pack came from can see their learners' progress.

### Workspaces, roles and content ownership
- **One account, many workspaces:** Personal (auto-created, free), Group (study group or tutor + class),
  Organisation (centre, school, department, company; has batches). Same data model and apps for all three.
- **Roles:** Owner, Admin, Teacher, Learner. In a peer study group every member can be a Teacher.
- **Ownership:** source material and packs belong to the workspace; notes and progress belong to the learner.
  Study material is not treated as private: packs live in the cloud and can be shared, while original files stay on the uploader's device.
- **Sharing:** private, workspace/batches, copy-by-link; public library later.
- **Versions:** published packs are immutable; edits publish a new version; stable concept/question IDs carry progress over.
- **Sign-in:** Google, email link, guest mode that upgrades via account linking.
- **Subject profiles:** presets (question types, tools, tone) per discipline, delivered by Remote Config, so one
  pack format serves engineering, medicine, school, law, languages, programming and workplace training.

### Policy & Budget
Institution settings in Firestore; model names, prompts, token budgets, feature flags and kill switches in Remote Config.

---

## 4. Apps

| App | On-device (Nano) | Cloud (Gemini) |
|---|---|---|
| **Pack Builder** (teacher) | Quick preview / outline of a section | Full pack generation from PDF, slides, images, lecture **audio/video**, URLs (URL context); diagrams as SVG/Mermaid (image diagrams while credits last); structured JSON output; server prompt templates |
| **Study Pack** (learner) | Flashcards, quizzes, spaced repetition, all offline | Regenerates/extends questions when the bank runs out |
| **Snap & Solve** | Photo of a question → hint ladder (hints never give the final answer) | Full worked solution; **code execution** verifies maths/physics numerically |
| **Answer Check** | Grades written answers against the pack's rubric (JSON), privately | Long-essay feedback with thinking enabled |
| **Explain** | Re-explain any passage: simpler / example / steps / analogy, streamed | Diagram as SVG/Mermaid |
| **Doubt Chat** | Single-turn quick answers from the pack | Multi-turn chat grounded in the pack |
| **Ink** | Reads and grades handwritten answers from the canvas (image input) | Reads pages the device can't; turns a sketch into a clean SVG diagram |
| **Dictation** | Cleans up speech into formatted text using the pack's vocabulary; spoken commands | Transcribes long recordings |
| **Listen** | n/a | TTS audio lessons, **multi-speaker "two teachers" discussions**, cached for offline |
| **Research** | n/a | Google Search grounding with citations, saved into the library |
| **Voice Viva** | n/a | Live API spoken practice / oral exam (online only, clearly labelled) |
| **Planner** | Daily plan rebuilt locally from mastery | Weekly review; **function calling** to create/reschedule study tasks |
| **Capture** (extension, Android share) | Classify + summarize captured content | Turn captures into pack additions |
| **Console** (teacher/admin) | n/a | Batch mastery dashboards, budget meter, assignment, pack review |

The Learner Model connects the apps: a Snap & Solve mistake becomes a flashcard, which lowers mastery,
which reshapes tomorrow's plan, which shows up in the teacher's batch dashboard.

---

## 5. Learning Pack format (`packages/pack-schema`)

Versioned JSON, validated with Zod, generated with cloud structured output:

```
Pack { id, version, source_refs[], level, language,
       concepts[]  { id, title, summary, prerequisites[], explanation_variants{simple,standard,deep} },
       questions[] { id, concept_ids[], type(mcq|short|numeric|long), stem, options?, answer, hint_ladder[], rubric },
       worked_examples[], diagrams[] { concept_id, image_ref, alt },
       audio[] { concept_id, audio_ref, transcript } }
```

Packs are the unit of cost: generated once, used by every learner in the batch.

---

## 6. Using everything, meaningfully

### Firebase AI Logic
| Capability | Used in |
|---|---|
| All 4 inference modes, chosen per task by the Kernel | Every app |
| On-device text + image input | Snap & Solve, Explain, Answer Check |
| On-device structured output (JSON/enum) | Grading, quiz generation, Kernel routing decisions |
| On-device streaming | Explain, Doubt Chat |
| `initializeDeviceModel` + download progress, inference-source reporting | Onboarding, badges, cost meter |
| Cloud `gemini-4-hydrogen` / `gemini-3.8-flash` / `gemini-3.5-flash-lite` | Pack building, chat, fallback (model names in Remote Config) |
| Cloud multimodal: PDF, image, audio, video input | Pack Builder |
| Long context (1M tokens) | Whole-book / whole-course packs |
| Structured output | Pack JSON |
| Thinking levels | Answer Check deep feedback, pack quality |
| Code execution | Snap & Solve verification |
| Google Search grounding, URL context | Research, Pack Builder from links |
| Function calling | Planner actions |
| Multi-turn chat | Doubt Chat |
| TTS (single + multi-speaker) | Listen |
| Live API | Voice Viva |
| Image generation (Nano Banana, quota) | Pack diagrams |
| `gemini-4-argon` (quota) | "Deep pack" mode + quality comparison in Hybrid Lab |
| Server prompt templates | Cloud-only Pack Builder prompts (protected, centrally managed) |
| Remote Config as prompt store | Hybrid prompts (templates aren't supported in hybrid mode) |
| AI monitoring | Cloud usage dashboards for README/demo |

### Supporting Firebase
- **App Check:** enforced; reCAPTCHA Enterprise on the hosted app (judges can't use debug tokens), debug provider for local development only.
- **Authentication:** Google and email-link sign-in, plus guest mode that upgrades; roles (owner / admin / teacher / learner) via Firestore membership docs.
- **Firestore:** workspaces, batches, members, packs (chunked into subcollections to stay under 1 MiB per document), per-learner progress summaries, usage counters; strict Security Rules (audited with the rules-auditor skill); offline persistence.
- **Remote Config:** prompts, model names, token budgets, per-plan limits, feature flags, kill switches; real-time updates.
- **Hosting:** web app + PWA + landing page; preview channels for testing.
- **Realtime Database:** presence ("who is in the room") and the live group quiz, where many small updates per second matter. Clients connect only while inside a live room, because the free plan allows 100 simultaneous connections.
- **Performance Monitoring:** custom timings for first word and total time, split by on-device and cloud, measured on real users' devices.
- **Analytics (web):** the study funnel (pack opened, question answered, hint used, returned next day), and which prompt variant a learner saw.
- **Prompt experiments:** two versions of a prompt (for example two hint styles) are delivered by Remote Config and compared in Analytics. Firebase's A/B Testing product supports iOS and Android only, so on the web this is done with Remote Config and Analytics directly.
- **Spark-compatible core:** no Cloud Functions needed; pack generation runs from the teacher's client through Firebase AI Logic. Media assets that would need Cloud Storage (Blaze) are kept small (Firestore chunks / Hosting) for the free plan.

---

## 7. Hybrid Lab: the stress test, as a feature
A console page plus a CLI-free in-browser runner over a fixed corpus (3 sample courses at different levels):
- **Grading agreement:** on-device vs cloud scores on the same answers
- **Quiz quality:** on-device-generated vs pack questions (cloud judge)
- **Latency & token limits:** per task, on-device vs cloud, behaviour past the on-device limit (chunking)
- **Cost:** % of interactions on-device, estimated cloud cost per learner per month vs a cloud-only baseline
- **Model comparison:** Hydrogen vs Argon pack quality (quota window)

Results are published in the README as charts. This is the unit-economics proof for the pitch.

---

## 8. Repo layout (pnpm monorepo, TypeScript)

```
learning-os/
  apps/app/                # React + Vite PWA: the learner app, classroom and console (roles)
  apps/extension/          # Chrome MV3 extension: capture, summarize and ask on the device
  packages/kernel/         # routing policy, inference modes, job queue, traces, cost model (unit-tested)
  packages/schema/         # Zod schemas + types for packs, roles, study events
  packages/learner-model/  # mastery, spaced repetition, aggregation
  packages/pack-builder/   # builds a unit's Learning Pack in the cloud
  packages/jobs/           # background job runtime (builds that survive reloads)
  packages/retrieval/      # search over a course's passages
  prompts/                 # versioned prompt files
  tests/rules/             # Firestore security rules tests (emulator)
  firebase.json, firestore.rules, firestore.indexes.json, remoteconfig.template.json
  LICENSE (Apache-2.0), README.md
```

---

## 9. Schedule (wave dates; the build order is in §13)

| Dates | Wave | Milestone |
|---|---|---|
| **Nov 19–20** | 0–1 | Validation spikes. Firebase project (own account) with AI Logic and App Check; quota project set up separately. Foundations: sign-in, workspaces, app shell, Kernel. |
| **Nov 20–23** | 2 | Material to pack, inside the quota window (about Nov 20–24): pack generation, SVG diagrams, image diagrams and Argon deep mode with credits. Three demo packs saved to the main project. Hydrogen vs Argon comparison captured. |
| **Nov 23–24** | 3 | Study loop: device readiness, Explain, practice with on-device grading, flashcards, learner model, adaptive plan, Snap & Solve, sync. |
| **Nov 25** | 4 | Teacher and admin: batches, mastery dashboard, usage and savings meter, tests. Sprint 3 quota request by **Nov 25, 10 AM PT** if needed. |
| **Nov 26** | 5 | Natural input: ink canvas, handwritten grading, smart dictation, command palette, teach-back, concept map. |
| **Nov 27–28** | 6–7 | As time allows: cloud extras, Hybrid Lab runs and charts, Chrome extension, Android. Design polish, hosting, installable app. |
| **Nov 29** | | Demo video (≤3 min), README (architecture, unit economics, Lab results), Devpost write-up, YouTube upload early. |
| **Nov 30** | | Bug bash, freeze 8 PM IST, submit. No commits after submission. |

---

## 10. Demo script (≤3 min)
1. **0:00–0:20** Problem + pitch: "AI tutoring whose cost grows mainly with your content, not your student count."
2. **0:20–0:50** Teacher uploads a chapter → cloud builds a pack with diagrams and audio.
3. **0:50–1:50** Learner on the desktop PWA turns on airplane mode: Snap & Solve hints, quiz, answer grading, all on-device with "ran on-device" badges.
4. **1:50–2:20** Back online: Research with citations, Listen, Voice Viva; queued jobs sync.
5. **2:20–2:50** Console: batch mastery by learner, usage meter showing the measured share that ran on-device and the estimated saving, Hybrid Lab chart.
6. **2:50–3:00** Close: any learner, any level, any institution.

---

## 11. Judging map

| Criterion | Evidence |
|---|---|
| Technological Implementation | Kernel routing with traces, every inference mode used deliberately, offline job queue, Remote Config prompt store, Hybrid Lab numbers |
| Design | Two connected products (teacher → learner) with one design system across web and desktop app, plus the extension and Android if they ship |
| Potential Impact | Named buyer, real cost/privacy/connectivity problems, any learner worldwide, measurable savings |
| Quality of the Idea | Hybrid inference as the **business-model enabler**: cost scales mainly with content, not students |

---

## 12. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Scope (14 apps) | One Kernel, one pack format, one design system; apps are thin views. Must-ship: Pack Builder, Study Pack, Snap & Solve, Answer Check, Explain, adaptive daily plan, Console. Should-ship: Ink, Dictation, Doubt Chat, Listen, Research, extension. Could-ship: Voice Viva, Planner actions, Android. |
| On-device quality for grading/quizzes | Pack provides rubric + answers so Nano judges against them, not from scratch; agreement measured in Hybrid Lab |
| Quota account expires (~Nov 24) | Main product lives in own Firebase project; paid-model outputs saved there; app degrades gracefully without paid models |
| Free-tier rate limits | Kernel backoff on 429/503, budget caps, model names in Remote Config |
| Large media on the free plan | Small assets in Firestore/Hosting; Storage only if moving to Blaze |
| Non-English learners | Cloud handles other languages; on-device targets English first |
| Judges may only watch the video | Hybrid behaviour visible in the first 30 seconds; badges on every result |

---

## 13. Build order

Each wave leaves a submittable product. Waves 1–4 are the product, wave 5 is the differentiator, 6–7 as time allows.

1. **Foundations:** sign-in, workspaces, roles; app shell + design system; Kernel (scheduler, traces, offline queue); pack format + subject profiles; App Check; Remote Config prompt store.
2. **Material to pack** (uses quota credits, until ~Nov 24): source upload; pack generation, review, regenerate; diagrams as code (SVG/Mermaid, free tier); image diagrams + deep mode (credits); publish, versions, offline sync.
3. **Study loop:** device readiness; Explain; practice with on-device rubric grading; flashcards; learner model, adaptive plan, cross-device sync; Snap & Solve.
4. **Teacher and admin value:** batches, assignment; mastery dashboard; cost meter; tests; remedial pack; sharing by link.
5. **Natural input:** ink canvas (stylus/finger/mouse); handwritten answer grading on-device; smart dictation with on-device clean-up; command palette + voice commands; teach-back; concept map; source citations.
6. **Cloud extras:** Listen; Doubt chat; Research; Voice viva; record a lecture → pack; sketch → clean diagram.
7. **Reach and proof:** Hybrid Lab; Chrome extension; Android; worksheets; live quiz.

Open checks for wave 5: Nano's accuracy reading handwriting (validate early); dictation must keep AI inference inside
Firebase AI Logic (clean-up on-device via the SDK, long audio via cloud Gemini audio input); the browser's built-in
speech input stays off unless the organisers approve it (ADR-008).

## 14. Submission checklist
- [ ] Hosted URL (web + installable PWA), testing instructions, demo login with no real PII
- [ ] Public GitHub repo, Apache-2.0 license visible in About, setup instructions, Firebase AI Logic imported and called at runtime
- [ ] No API keys, debug tokens, service accounts or .env committed
- [ ] Demo video ≤3 min on YouTube (public, English)
- [ ] Devpost text: how Firebase AI Logic is used, features, value proposition; platform selected: Web/Chrome (add Android only if the Android app ships)
- [ ] Disclosure of templates/libraries used; summary of what was built during the submission period
