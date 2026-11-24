# Hand-off: where Learning OS stands and how to pick it up

Written Nov 24, 2026 for a new Claude session (possibly on a new Claude account). Read this first, then `AGENTS.md`, `CLAUDE.md` and `docs/redesign/`.

## 1. The project in one paragraph

Learning OS is a hybrid-AI learning platform for Google's #BuildHybridAI 2026 hackathon (Devpost). Submission closes **Nov 30, 2026, 2:00 PM PT (Dec 1, 3:30 AM IST)**; judging Dec 10–16. Judges score: use of Firebase AI Logic hybrid inference, design, impact, idea. All AI goes through Firebase AI Logic: Chrome's built-in Gemma 4 on the device, Gemini in the cloud. Client-only, Spark plan, no server.

## 2. Where the code is

| What | Where | State |
|---|---|---|
| **New app (the one being built)** | `apps/app` | Rebuild per `docs/redesign/`. About 55–60% done. |
| Old app (fallback) | `apps/web` | Full feature set from PRs #1–#62. Stays runnable until the new app replaces it (package P14). |
| Engine (reused by both) | `packages/kernel`, `learner-model`, `pack-builder`, `schema`, plus new `jobs`, `retrieval`, `visuals`, `workers` | |
| Chrome extension | `apps/extension` | v1 merged (#62); v2 is package P10. |
| Redesign spec | `docs/redesign/` (review, product-spec, design-direction, architecture, build-plan, `handover-port-pass.md` on the #84 branch) | Merged #63. |
| Test run on real Chrome + paid models | `docs/validation/test-run-2026-11-23.md`, `samples/packs/` | Merged #64. |

## 3. Rebuild status (packages from `docs/redesign/build-plan.md`)

**Merged:** P0a contracts (#69), P0b app shell and design system (#65–#70), P8 device/cloud control (#71), P2 Home and omnibar (#72), P7a Learn/Cards/Map/Today (#73), P7b Practice/Progress (#75), P5a visual blocks (#76), P1 jobs and worker (#77), P4 library/RAG/web import (#78), P3 syllabus to course (#79), P6 course tutor (#80), P9a voice input (#81), brand and Home polish (#82).

**Open, not merged:**
- **#83 Accounts**: Google and email-link sign-in, guest → account upgrade, sign-out warning, account menu. Gate green. **The sign-in review CLAUDE.md requires was started and stopped: run it first**, fix blockers, then merge.
- **#84 Lab** (stacked on #83): Hybrid Lab / Kernel lab page for judges. Merge after #83.
- The full remaining order is in `docs/redesign/handover-port-pass.md` on the #84 branch.

**Still to do, in this order:**
1. Finish #83 and #84.
2. "Port what the old app had" into `apps/app` (not reachable in the new app yet): workspaces and roles; Usage and device setup; Snap & Solve, handwriting (ink), teach-back, Listen audio; Classroom (P11: classes, invites, assign, tests, Marks to confirm, Insights) and workspace policy; offline PWA shell.
3. P12 rules and data for the new records (courses, units, sources, threads), with emulator tests.
4. P5b advanced visuals, P9b audio overview / voice tutor (first to cut), P10 extension v2.
5. P14 cutover: hosting, README with measured numbers, judge instructions, accessibility pass, remove `apps/web`.

## 4. Owner preferences and rules (important)

- **Usage:** the owner pays for Claude usage. **Never start more than one sub-session without an explicit yes on the count.** The rebuild runs as **one** session. No subagent fan-out; one review subagent only where CLAUDE.md requires it (Kernel routing, grading, sync, rules, sign-in).
- **Quality bar:** the owner rejected the old UI and a static shell. No hardcoded or fake data in the UI; real data and the real Kernel everywhere; animated, polished, AI-forward design (shadcn + React Bits + Aceternity, "Ink and Signal"). Judge by what the owner sees, not by green tests. Walk screens in a real browser on the real model.
- **Models:** Sonnet 5.5 for build work unless the owner says otherwise.
- **Never:** deploy (rules, hosting, Remote Config) without the owner's yes; commit or print secrets (`apps/web/.env.local`, `apps/web/.env.quota.local`, the App Check debug token, which also shows in the browser console); call AI outside Firebase AI Logic; work around permission denials.
- **Linear:** workspace `md-abid-hussain`, team `MD`, project **Learning OS**. In Review when a PR is open, Done when merged. The Linear connector must be reconnected on a new Claude account.
- **Claims:** tracked with claimkeeper in `.claims/` (17 claims). Changing a claim's meaning is the owner's decision.

## 5. Owner to-dos

- Register the App Check debug token in **`learning-os-ai`** (App Check → Apps → Manage debug tokens). Without it every cloud call on the own project returns 403.
- Deploy rules after P12 merges: `pnpm deploy:rules:own`.
- Ask on the hackathon Discord whether an in-browser embedding model (EmbeddingGemma in a worker) is allowed alongside Firebase AI Logic.
- **Keep** `C:\Users\abid1\Documents\chrome-ai-copy`: it is the owner's dev Chrome profile for on-device (Gemma 4) testing. Do not delete it or sign out of anything in it.
- The credits project `fbailogic26vrt-3061` expires Nov 24; after that only `learning-os-ai` and on-device work.

## 6. Firebase and testing

See `docs/dev/firebase-projects.md` and `AGENTS.md`. Own project `learning-os-ai` (permanent, judges use it). On-device testing needs Chrome 158+ with `gemma4-for-built-in-ai`, `prompt-api-multimodal-input`, `prompt-api-sampling-mode` enabled, `decisions-api` at Default, and on the owner's PC the launch switch `--disable-features=OnDeviceModelForceCpuBackend` for the GPU. Measured: first word about 1 s on the GPU.

## 7. Finding the earlier sessions (on the owner's PC)

Claude Code keeps transcripts under `C:\Users\abid1\.claude\projects\`. One folder per working directory; worktree sessions have their own folder named after the worktree.

| Session | Transcript |
|---|---|
| Coordinator (this conversation, Nov 19–24) | `C--Users-abid1-Desktop-google-dev-hack\3c5492a9-8a7c-4616-8fc9-d9b43ca9eb30.jsonl` |
| Full rebuild (single build session, #71–#84) | `C--Users-abid1-Desktop-google-dev-hack--claude-worktrees-admiring-kalam-be746b\31925e59-5bd3-45bd-a3e3-ce570e08123b.jsonl` (worktree branch `claude/affectionate-ptolemy-256ae9`) |
| Redesign review and spec (#63) | `…--claude-worktrees-xenodochial-wing-2c32de\b4fff19b-de90-4e74-b258-191f3ecbdf53.jsonl` |
| Credits test pass and seed content (#64) | `…--claude-worktrees-exciting-nash-225b89\756167a1-e16c-4d8c-a96a-0911ba69810e.jsonl` (unmerged seed work on branch `claude/exciting-nash-225b89`) |
| Chrome extension v1 (#62) | `…--claude-worktrees-happy-goodall-99885b\202f1457-bab2-4b98-887c-777a6a29078d.jsonl` |

Older sub-sessions (PRs #1–#61) were deleted on Nov 24; their work is in git history and their PR descriptions.

Claude's memory notes for this project: `C:\Users\abid1\.claude\projects\C--Users-abid1-Desktop-google-dev-hack\memory\` (project status, preferences, usage rule, Linear conventions). Copy them if the new account uses a different Windows user.

Local copies of the claude.ai artifacts (account-bound, not in git): `exports/claude-artifacts/` (feature map, old design system and screens, **redesign mockups**), see its README.

## 8. How a new session should start

1. `git pull` on `main`; `pnpm install --frozen-lockfile`.
2. Read this file, `AGENTS.md`, `CLAUDE.md`, `docs/redesign/build-plan.md`, and `docs/redesign/handover-port-pass.md` (`git show origin/<#84 branch>:docs/redesign/handover-port-pass.md` until #84 merges).
3. Resume at §3 "Still to do", step 1. One session, real data, real model, small PRs.
