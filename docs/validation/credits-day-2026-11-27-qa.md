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

## Needs owner (Classroom with two real Google accounts)

1. In a hosted or dev build on the credits project, sign in with Google as account A (teacher). Classroom, name a class, Assign a unit, Invite tab, Make a link, copy it.
2. Tests tab, New test (Choose for me), open it now and close it in 10 minutes, Schedule.
3. Sign in as account B (learner, another browser profile). Open the link signed out, check you land on "Sign in to join" with the progress notice, sign in, check you come back to the invite and join.
4. As B take the test (type one answer and write one with the pen), submit. As A open Marks to confirm, confirm every mark.
5. As B, after the close time: the result appears ("Reviewed by your teacher"). Before confirmation it must read "Marks pending your teacher's check". As A, Insights shows B as started once B has studied a unit; "N haven't started" shows beside Weak concepts.

## Other observations

- Home "Up next" read "The High Renaissance · Unit 3 of 6" (it is unit 2) while unit 1 and unit 6 were built; Suggestions said "Set an exam date" while "Exam in 42 days" was shown.
- The Library web-search source listed britannica.com three times.
- After the build's 429 the Jobs sheet said "Waiting to try again" while the course page said "Stopped · The cloud isn't reachable" for a moment; the job then restarted from the study brief rather than from the sections step.
