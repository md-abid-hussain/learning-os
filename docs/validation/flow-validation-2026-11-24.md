# Flow validation, Nov 24 2026 (round 1, partial)

Run in Chrome 158 with the owner's dev profile (port 9225, shared), app on port 5189, against `main` at c00afc1. Cloud calls return App Check 403 on this machine (owner's to-do), so every cloud path is **not verified**; device paths ran on Gemma 4. Screenshots: `docs/validation/screenshots/`.

## Pass / fail per flow

| Flow | Result | Route |
|---|---|---|
| Landing, Continue as guest | Pass | n/a |
| Home omnibar: ask | Pass with bug F1 | Device 949 ms |
| Home omnibar: paste syllabus, preview, Go | Pass | Device |
| Syllabus read and review | Pass with F5, F6 | Device 3 to 11 s |
| Add course without building | Pass | n/a |
| Unit build | Fails as expected on App Check; F2 | Cloud, not verified |
| Jobs sheet (stopped job, retry) | Pass; pause, resume, cancel not exercised live (needs a running job) | n/a |
| Library: add note, cited ask | Pass with F3 | Device 18 s |
| Library: web import, web search | Not verified (cloud) | n/a |
| Study: Today, pack home, Learn, Cards (empty), Map, Practice, Progress | Pass with F4 | n/a |
| Practice: hint, wrong answer | Pass; no explanation after a miss | n/a |
| Course tutor: Guide me with citations and visual chips | Pass with F7 | Device 3.9 s |
| Tutor: Explain, Quiz me, Check my work, Web, visuals, run on cloud | Not run | |
| Route sheet, Lab tabs, voice, offline, phone width, keyboard pass | Not run | |

## Findings

| # | Flow, step | Expected | Actual | Route | Severity |
|---|---|---|---|---|---|
| F1 | Home ask, answer | Rendered text | Raw `**Process:**` markdown shown; `Omnibar.tsx` uses `StreamText` with `whitespace-pre-wrap` instead of `Markdown` (`home-ask-28s.png`) | Device | Medium |
| F2 | Course page, failed unit build | Plain message as in Jobs sheet | Raw SDK error with the `firebasevertexai` URL; `CoursePage.tsx:144` should use `friendlyError` (`unit-build.png`) | Cloud | Medium |
| F3 | Library cited answer | Clean sentence | Stray space before punctuation ("stroma .") where `[P1]` is stripped; "Used 1 passages" grammar (`library-cited.png`) | Device | Low |
| F4 | Study Map and course roadmap | Whole graph visible with margin | Nodes clipped at left and right edges despite `padding: 0.12` in `FlowView.tsx`; text tiny in review step (`study-map.png`, `course-page.png`, `syl-review.png`) | n/a | Medium |
| F5 | Syllabus review | Exam date picked up | "Final exam 12 December" gave "No exam date found"; the model sometimes makes Midterm and Final units | Device | Low |
| F6 | Course page header | One title line | "Intro to Python" repeated as subtitle | n/a | Low |
| F7 | Tutor | Course title everywhere | Suggestion chip "Explain gettysburg address (argon) to me", and source name "Gettysburg Address (Argon)" shown twice as citations 1 and 2 for one passage | Device | Medium |
| F8 | Home | Compact card | "Up next" card has a large empty gap above the buttons | n/a | Low |
| F9 | Top bar route chip | Current latency | Shows stale "slow · 11 s" after later faster runs | n/a | Low |

Not mine to fix: none of the findings above belong to another session's area.

## Fixed in the first fix PR

F1 (answer rendered as Markdown), F2 (friendly unit error), F3 (citation spacing), F4 (flow fit by hand with margins), Settings link to /welcome (requested by the coordinator). F7 turned out to be the pack title in the profile data ("Gettysburg Address (Argon)"), not a code bug; the duplicate citation chips remain.

## Left to do

Fix F1, F2, F3, F4, F7 in small PRs; walk the remaining flows in the table; re-walk after other sessions merge.
