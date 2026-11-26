# Flow validation, Nov 26 2026 (round 2)

Run in Chrome 158 with the owner's dev profile (port 9224, `OnDeviceModelForceCpuBackend` disabled), app on port 5192 from `main` at 807dfb5 plus this branch, driven with puppeteer-core. Cloud calls return 403 on this machine, so every cloud path is **not verified**; device paths ran on Gemma 4. The profile already held one course ("Linear equations"), so the Study flows used it.

## Round 1 findings, re-checked

| # | Result |
|---|---|
| F1 Home answer as Markdown | Fixed in #105 (not re-run this round) |
| F2 friendly unit-build error | Fixed in #105 (cloud, not re-run) |
| F3 stray space where `[P1]` is stripped | **Not fully fixed in #105**: the Library strip left a space only where a marker sat mid-sentence and the Tutor never got it ("addition of 6 ."). Fixed now with one `stripCitationMarks` used by Library and Tutor |
| F4 flow clipped at the edges | Fixed in #105; roadmap in the review step is complete, margins fine. Text in a 3-unit horizontal chain is still small (about 8 px), see below |
| F5 exam date | Verified fixed (#123): "Final exam 12 December 2026" gave 12-12-2026 and no exam-only unit |
| F6 repeated course title | Verified fixed (#123): one title line on the review step |
| F7 duplicate citation chips | Verified fixed (#130): each tutor answer shows one chip per passage |
| F8 Up next card gap | **Fixed now**: an empty chip row was still rendered between the subtitle and the buttons |
| F9 stale route chip time | Verified fixed: the chip tracks the latest device first word (1.2 s, 5.0 s, 16 s as the runs changed) |

## Flows walked

| Flow | Result | Route |
|---|---|---|
| Landing, Continue as guest | Pass | n/a |
| Home, Paste a syllabus, Read it, review | Pass: 1 course, 3 units, exam date picked up | Device 16 s |
| Tutor: Guide me, Quiz me (existing thread) | Pass, one chip per answer | Device 1.2 to 9.7 s |
| Tutor: Explain | Pass, correct worked example | Device 3.4 s |
| Tutor: Check my work | Runs, but see N1 and N2 | Device 2.7 s |
| Route sheet | Pass; **N3** found and fixed | n/a |
| Lab: Usage, Compare, Benchmark, Device tabs | All four open with content, no console errors | n/a |
| Phone width 390 px: Home, Tutor, Study, Library | No horizontal overflow; Tutor input and bottom bar usable | n/a |
| Keyboard: Tab through the shell and Home | Every stop shows a focus ring | n/a |
| Classroom: join notice, assigned-unit notice, ink in test answers, join link after sign-in | Already on `main` (#129, #133, #147, #126); not walked here, needs the Auth and Firestore emulators | n/a |

## New findings

| # | Flow, step | Expected | Actual | Status |
|---|---|---|---|---|
| N1 | Tutor, Check my work | The learner's working quoted back correctly | Gemma wrote "2x + 3 = 1" for "2x + 3 = 11" and called a wrong answer wrong for the wrong reason | Model quality; re-run on the cloud model |
| N2 | Tutor, Check my work | A passage count that matches what was sent | "used 32 passages" against 5 or 6 for other modes | Not investigated; likely the whole course is sent in this mode, confirm |
| N3 | Route sheet "NOW" line | Sentence matches the chip | Chip said Device, sentence said "Ran in the cloud because this device has been slow" (the cloud was planned, the device ran) | **Fixed**: a planned-cloud reason that ended on the device now reads "Ran on this device because the cloud could not be used just then." |
| N4 | Course review, roadmap | Readable node text | Three-unit horizontal roadmap fits to about 0.6 zoom, labels about 8 px | Open, low (`FlowView.tsx`) |

## Fixed in this round's PR

F8, F3 (properly), N3, each with a test where it is logic (`stripCitationMarks`, `reasonSentence`).

## Not verified (for the real cloud model on Nov 27)

Any cloud path: unit build, web import and search, Tutor on the cloud, cloud grading. Dictation (needs a microphone), the image step, real handwriting, the learner half of the Classroom flow (emulators), offline mode, screen reader, a real phone.

## Later in round 2 (Gemma 4, Auth and Firestore emulators with the real rules)

| Flow | Result |
|---|---|
| Course review roadmap, 8 units | Fixed in #187: top to bottom at full size |
| Omnibar ask (real typing and Enter) | Pass, device 23 s |
| Tutor "Draw this" on the device | **Fails**: "That could not be drawn" after about 30 s and about 60 s, on two different answers. Cause not investigated (visuals and model output, not the screen); retry on the cloud model |
| Snap & Solve typed `5x+7=3x+19` | Pass: three hints (1.6 to 3 s each), none gives the answer, no "Hint n:" prefix, equation read as an equation. "Show worked solution" is cloud and was not run |
| Library: PDF import (small text PDF) | Pass: one passage, a short summary written on the device |
| Audio overview | Screen renders; Make overview fails with a plain message with no cloud (403), as expected. Real run needs the cloud |
| Dictation | Not run: needs a microphone |
| Classroom: teacher creates a class, Assign units (real click on the chip), invite link | Pass: "1 unit assigned to the class", the chip shows "assigned" |
| Classroom: learner opens the link as a guest | Fixed in #210 (was "invalid"); now Sign in to join, back on the invite after sign-in, joins |
| Classroom: learner sees the progress notice | Pass on the join page and on "Assigned to you" |
| Classroom: learner takes the test, answers by ink | Pass: Write mode, read back on the device, confirm, submit 10 of 10 |
| Classroom: teacher Marks to confirm | Pass: 10 answers with the device's provisional mark, one confirmed with Save and next |
| Classroom: release of results after the window closes; Insights after marks | **Not verified**: the shared Auth and Firestore emulators were shut down by something else (probably another session's rules run on the same ports) before the window closed |

### Ink read-back (for MD-254)

A deliberate squiggle in a written test answer was read back on the device as "A symbol resembling a 'w' shape" after 31 s. So the device model describes marks it cannot read instead of returning empty text, and takes about half a minute for a single line. Real handwriting was not tried. Recorded, not fixed.

### Found while walking

- A thrown screen or failed lazy chunk showed React Router's "Hey developer" page (no error boundary): fixed in #210.
- The Auth emulator's guest user from an earlier emulator run makes sign-in fail with "That did not work" after the emulator is restarted (the old anonymous user no longer exists). Dev-only; fix by clearing `firebaseLocalStorageDb`.
- The dev Chrome on 9224 was closed three times while scripts were running, and the emulators once; shared ports make long walks fragile.

## Classroom results release, finished (own emulator ports, after #257)

Auth and Firestore emulators on their own ports (auth 9280, firestore 8280, real rules), Chrome, Gemma 4. A test closed 5 minutes after it was scheduled.

| Step | Result |
|---|---|
| Learner submits before the close | "You will see your result after the test closes on ... and your teacher has confirmed the written marks." |
| Teacher: Marks to confirm, 10 answers, a mark picked and Save and next for each | Pass: "All marks confirmed", "Learners see their results when the test window closes." |
| Learner, marks confirmed but the window still open | Still no score (as the spec says) |
| Learner, after the window closed | Pass: "Your result: 20 out of 30", chip "Reviewed by your teacher", weakest concept, per-question marks |
| Learner, closed with a mark unconfirmed (earlier run, #257) | "Marks pending your teacher's check. ..." |
| Teacher Insights after the test | Renders: Started 0/1, "Nobody has started" (the learner only took the test, not the unit), a note that answers and notes are never shown. Minor: "Weak concepts 6, Half below Practising" appears with "No practice yet", which reads oddly before anyone has studied |

## Cloud test (credits day)

- [ ] Tutor, "Draw this" on a plain explanation: a diagram appears (cloud model).
- [ ] Snap & Solve: "Show worked solution" on `5x+7=3x+19` returns steps ending at x = 6.
- [ ] Audio overview for a unit with a built pack: Make overview produces audio that plays (Two voices and Narrated).
- [ ] Course roadmap review with a real 8-unit syllabus built on the cloud.
- [ ] Classroom, teacher: after the test window closes and every written mark is confirmed, results release; Insights shows the class.
- [ ] Classroom, learner: the result appears after release.
- [ ] Ink: handwriting of a real sentence read on the cloud model; compare with the device (MD-254).
- [ ] Dictation into the tutor with a microphone.
