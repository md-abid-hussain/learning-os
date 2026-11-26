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

## Round two: a phone-width walk and the sign-in journey

Phone walk: production build, fresh context at 390 by 844 with touch (a narrow desktop window, so the app's width-based phone layout showed; a real phone has no on-device model and uses the cloud). Sign-in: the development server against the Auth and Firestore emulators (a production build refuses emulator mode), a guest with one answered practice question signs in with an email link. No cloud calls. Google sign-in was not run (its popup cannot be driven headlessly).

### What worked

- No horizontal scroll on Welcome, Home, Course, Learn, Practice, Tutor, Lab, Library or Classroom at 390 px; the bottom bar (Home, Library, a mic button, Study, Class) and the route chip fit the top bar.
- Tutor, Lab, Library and Classroom read well and the chips wrap cleanly.
- Sign-in as a guest with work: the "Keep your work" page explains that the work stays and follows the learner, offers Google or an email link, and says what happens if you leave without an account. After the emailed link the learner lands on Home, a toast says "Your work from this device is now in your account", and the guest's practice card is still there. (A new address upgrades the guest in place, so no move dialog appears; the dialog is for an address that already has an account, which hits the sign-in bug reported earlier.)

### Findings, ranked

1. **The Lab is hard to find on a phone, and on a desktop.** It is not in the rail or the bottom bar; it is reachable from the route control's sheet ("Open the Lab") and the signed-in account menu. A judge told to "open Lab, Compare" has no visible entry. JUDGES.md now says how (route control, then "Open the Lab"), but a Lab link in the rail's footer (and the phone's account menu) would remove the hunt. Screens: rail and phone bar, `shell/nav.ts`.
2. **Phone: the Cards screen shows a "Space" key hint on "Show answer"** (no keyboard on a phone) and "Remove card" and "Due now" wrap to two lines each in the header row. Fix: hide the key hint on touch widths; keep the header labels on one line. Screen: Cards.
3. **Phone: small tap targets.** The account button is 22 by 40 px; the course page's exam date field and the tutor's course link are under 40 px high. Fix: at least 44 by 44 px for the account button. Screens: top bar, Course, Tutor.
4. **The guest's account button does not open a menu on a phone** in this walk (it went to sign-in); a guest has no visible place to sign out, see their data or find the Lab. Check whether this is intended. Screen: top bar.
5. **Toast over the bottom bar.** "Your work from this device is now in your account" sits over the mic button and stays; it should clear after a few seconds. Screen: toast region on phone.

### Changes made here (my area)

`docs/JUDGES.md`: the Lab is reached through the route control's "Open the Lab".

### Not covered

Google sign-in, the sign-in link opened on a different device, sign-out, and a real phone (touch behaviour, the keyboard, the cloud-only tutor).

### Update: shell fixes after the phone walk

- **Finding 1 (Lab entry): fixed.** "Lab" is now an item in the left rail, below Notes, and stays in the account menu (the phone's route to it, like Notes). JUDGES.md says so.
- **Finding 3 (tap targets): fixed.** Account button 44 by 44 px (it was squeezed to 22 by 40 in a narrow top bar), the exam date field 127 by 44, the tutor's course link 106 by 44 (padding with negative margin, so nothing moves).
- **Finding 4 (guest account button): withdrawn.** It does open a menu (motion, theme, Keep my work: sign in, Sign out, Notes, Snap and Solve, Lab, Settings). My walk used a synthetic click, which Radix ignores; a real tap opens it. Nothing to change.
- **Finding 5 (toast): partly an artifact, partly fixed.** The toast stayed because my hidden test tab pauses toast timers. The real overlap was that on a phone the toast sat over the bottom bar and its mic button; toasts now sit 104 px above the bottom edge on phones, with a 4 s duration set explicitly.

Before and after: `docs/validation/screenshots/shell-before-*.png` and `shell-after-*.png`.
