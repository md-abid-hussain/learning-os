# The judge's first five minutes, 2026-11-26

A stranger's walk through `docs/JUDGES.md` on a production build (`vite build`, `vite preview`), in a fresh browser context (no sign-ins, nothing stored) in desktop Chrome 158 with on-device Gemma 4 ready, driven by script with screenshots. No cloud calls were made. Path: Welcome, Continue as guest, Home, a demo course, Learn, Practice, the Tutor on the device, the Lab.

Limit of the method: the driven tab reports `visibilityState: hidden`, which pauses the entrance animations, so a few early screenshots showed faded or blank content (the Welcome hero, the course title). A re-run with a longer wait showed the Welcome page fully drawn. Those were discarded as artifacts; only what held up is below.

## What worked as written

- Welcome: the hero, the route demo and the new "Gemma 4 is ready on this device" card read well; "Continue as guest" reaches Home in one click.
- Home, course list in the rail, the Linear equations course (7 concepts), Learn (explanation, worked examples, "Simpler / Example / Step by step / Analogy"), Practice (10 questions, a hint that does not give the answer away, "Correct." and "Next question") and Cards all open and behave.
- Tutor on the device: a question about the course answered with sources ("used 6 passages from Linear equations (Argon)") and the chip "Device 1.9 s private"; "Run on cloud" is offered on the answer.
- Lab opens on Usage ("AI calls 3, stayed on this device 100%, cloud calls 0"), with Compare, Benchmark and Device tabs.

## Findings, ranked

1. **Home can open empty on a first guest visit.** In one of two fresh-profile runs, Home showed "Get started: Add your first course" and an empty COURSES rail for at least four seconds before the three demo courses appeared; in the other run they appeared in 0.26 s. A judge who sees "Add your first course" may think there is no demo content and leave. (It may be partly the hidden-tab artifact above, so confirm in a foreground tab.) Fix: keep Home on a skeleton until the first-run seed has finished, or seed before the first paint. Screen: Home, `data/seed.ts`.
2. **Slow-looking numbers on first use.** The top-bar chip counts up while a call runs and showed "Gemma 4 · 11 s" to "40 s" in the first minute (the warm-up and the first answers overlap); "Simpler" took 11 s; the first tutor answer took 16 s after sending; Lab, Device says "First word in about 12.2 s on this device", which a judge will read next to the README's 1.3 s. Fix: label the chip's count "warming up" until the first real answer; do not show a first-word figure from warm-up samples in Lab, Device (use the median of answers, as Usage does); and say on the first answer "the first on-device answer is slower while the model loads". Screens: top-bar route chip, Lab Device tab, kernel runtime.
3. **Lab Usage shows two different numbers.** The first view showed "AI calls 3, 100% stayed on this device"; after visiting Compare, Benchmark and Device and returning to Usage it showed "AI calls 0, stayed on this device 0%", while still saying "3 of 5" answers below. Fix: keep the window selection (7 days) stable across tab changes and read the same data. Screen: Lab, Usage.
4. **Practice keeps "Hint 1" on screen after a correct answer and keeps the "Hint 1 of 2" button**; harmless but reads as unfinished next to "Correct." Fix: collapse the hint once the answer is checked. Screen: Practice.
5. **"Start" on a course card goes to Today (/study), not the first concept**, when started from Home's UP NEXT; from the course page it goes to the unit overview. Two different destinations for the same word. Fix: one destination, the first concept's Learn page. Screens: Home UP NEXT, Course.
6. **Cloud-only buttons with the cloud unavailable.** "Run on cloud" and the Lab's cloud arms are visible; when the cloud refuses (App Check not yet enforced for the project, or the owner has not deployed), a judge sees an error. JUDGES.md already says so under "If something does not work"; consider a plain "The cloud is not reachable right now" chip instead of a raw error. Screens: Tutor answer, Lab Compare.

## Changes made here (my area)

`docs/JUDGES.md`: step 1 now says the guest workspace has three built courses and names them; a note before the tour says the first on-device answer can take 10 to 20 seconds and which course to open. Wording kept consistent with the tracked claims; no new claim.

## Not covered

Classroom (step 6 of the tour), the Lab Compare and Benchmark runs themselves (they call the cloud), signing in, and the phone layout.
