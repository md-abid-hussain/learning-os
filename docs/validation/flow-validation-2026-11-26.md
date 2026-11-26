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
