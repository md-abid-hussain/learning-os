# Credits day, Nov 27 2026: qa cloud checks (MD-443, MD-410, MD-414)

Run as a guest in the shared Chrome (own tab) against the dev server, on the credits project with the device model present. Cloud was chosen through the route sheet's "Prefer the cloud". Daily cloud allowance for the guest ran from 200 down to 26 during the day, shared with the other sessions' calls, so timings are not published numbers. A 429 was retried once before being called a bug.

## Results

| Check | Result | Notes |
|---|---|---|
| Syllabus read, art history (`subjects/art-history-renaissance-impressionism.md`) | Pass | 6 units in order, exam date picked up, no exam-only unit (read on the device) |
| Syllabus read, genetics | Pass | 6 units; both exam dates found (30 Nov class test as the first, final 15 Jan listed under "Also"); no exam-only unit |
| Unit build on the cloud, art history units 1 and 6 | Pass after fix | Build this unit did nothing for the long course id: **fixed in #329** (job id longer than 64 characters threw a silent ZodError; New course "Build all units" had the same cut). After the fix unit 1 built (15 concepts) with one automatic retry after a 429, unit 6 built (14 concepts) |
| Unit build on the cloud, genetics units 1 and 2 | Pass | 13 concepts in unit 2 |
| Course builds for physiology, structures, circuits, law | Cited: ai-bugs | Not run here, to save quota |
| Home ask | Pass | Cloud, 1.2 s |
| Tutor: Guide me, Explain, Quiz me, Check my work | Pass | Check my work caught a false claim and named the right people; Explain showed "[P2, P28]" raw with one chip: **fixed in #330** |
| Tutor: Web mode | Pass | Answer with three web sources, 19 s |
| Practice: written grading | Pass | Cloud, 1.1 s, rubric feedback, partial mark |
| Snap & Solve `5x+7=3x+19` | Pass | Three cloud hints that stop before the answer; worked solution x = 6, "Checked by running the calculation" |
| Listen / TTS (one concept) | Pass | Script, two voice parts, saved on the device, plays offline, 50 s |
| Audio overview (whole unit, narrated) | **Fail, open** | "Something went wrong while making the lesson"; console: "The model returned no answer (MAX_TOKENS)". Raising `cloudMaxOutputTokens` to 4096 and 8192 on `scriptTask` did not help (the failing run grew from 9 s to 27 s to 42 s, so the thinking uses the whole limit). Needs a thinking cap in the Kernel or adapter, or a different prompt. Reported to the coordinator for ai-bugs; nothing merged |
| Draw this | Pass | Cloud, drew in 5 s |
| Library: web search source | Pass | 4 passages, short summary, six source sites |
| Genetics content checks | Pass | Tutor answer for Aa x Aa gave 25% AA, 50% Aa, 25% aa and 1:2:1 |
| Hosted steps | Blocked: needs hosting deploy | Nothing in this list was run on a hosted build |
| Classroom with two real accounts | Pass (test accounts) | See the Classroom section below |

## Classroom with real Auth and the deployed rules (MD-414)

Done after the owner approved generated Email/Password test accounts (example.test addresses on the credits project only; passwords kept only in a git-ignored env file, never written down elsewhere). A teacher and two learners, each in its own browser context, against the dev server on the credits project.

| Step | Result |
|---|---|
| Teacher account created, class created, a unit assigned, invite link made | Pass |
| Teacher schedules a 10-question written test from a built art-history unit, window closing in 7 minutes | Pass |
| Learner opens the link as a guest | Pass: "Sign in to join" with the progress notice |
| Learner creates an account, joins, sees the test in Tests ("Works offline") | Pass |
| Learner takes the test and submits | Pass; "You will see your result after the test closes on ... and your teacher has confirmed the written marks." |
| Teacher: Marks to confirm, ten marks confirmed | Pass |
| Learner after the window closed | Pass: "Your result, 20 out of 28, Reviewed by your teacher", weakest concept, per-question marks |
| Teacher People and Insights | Pass: two members, one learner; Insights "Nobody has practised yet", Weak concepts "–" |
| Second learner account | Created and reached the join page |

Not covered: the Google consent screen and real Google accounts.

### Findings

1. **A click on "Join the class" right after creating an account does nothing.** The button showed, enabled, with the invite and notice; a real mouse click within about 10 seconds of the account being created (and the "bring this device's guest work" prompt answered) neither showed "Joining" nor an error. About 25 seconds later the same click worked, and a programmatic click at the first moment also worked later. It looks like `join()` returning early while the new account's services are not ready (`if (!db || !invite) return;` in `JoinPage.tsx`) with no message. Repro: guest opens a join link, create an account, answer Yes to the guest-work prompt, click Join at once. Likely owner: dev-fixes (auth hold) with a small `JoinPage` change (disable the button, or say "Getting your account ready", until ready).
2. **The "bring this device's guest work into your account?" prompt holds the whole app (a blank page with only the prompt) even for a guest with no work.** Skipping it when there is nothing to move would remove a step from the join path. Likely owner: dev-fixes.

## Other observations

- Home "Up next" read "The High Renaissance · Unit 3 of 6" (it is unit 2) while unit 1 and unit 6 were built; Suggestions said "Set an exam date" while "Exam in 42 days" was shown.
- The Library web-search source listed britannica.com three times.
- After the build's 429 the Jobs sheet said "Waiting to try again" while the course page said "Stopped · The cloud isn't reachable" for a moment; the job then restarted from the study brief rather than from the sections step.
