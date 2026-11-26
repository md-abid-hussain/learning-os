# Regression pass, Nov 26 2026

Latest `origin/main` (b821eb4 for the second half), production build served with `vite preview` on 5192, shared dev Chrome (Gemma 4), my own tab, emulators on 8280 and 9280 for sign-in and Classroom. No cloud calls: the Lab start switches were set to Device for every kind before the interactive walks, and cleared afterwards.

## Gate, local

`pnpm install --frozen-lockfile`, `pnpm test` (app 1204, other packages 276, 365, 20, 5), `pnpm typecheck`, `pnpm build`: all green. `pnpm run test:rules` on my own emulator ports: 14 files, 1591 tests, all pass.

## Route walk, production build

23 routes x light and dark x 1280 and 390 px = 92 loads: Welcome, Home, New course, Today, Progress, Library, Notes, Snap, Lab, Settings, sign-in, Classroom, Audio, course page, Tutor, course Audio, and the pack routes (pack home, Cards, Map, Practice, Learn, Teach-back, Listen). No console errors, no page errors, no horizontal overflow, no router error page, no unnamed buttons. (A first dark 390 px pass returned blank pages for 10 routes because the tab was in the background; re-run in the foreground it was clean.)

## Dead-button probe

73 buttons clicked, one at a time after a fresh load, on Home, Today, course page, Tutor, Library, Notes, Lab, Settings, pack home, Cards and Practice (destructive, cloud and microphone buttons skipped). 55 changed the page. The 18 that did not were checked:

- "Make something else from this answer" and "Account menu": both open their menu (my probe missed the popover); no problem.
- Already-selected states (Usage, 7 days, Full, the "sources" filter): nothing to change.
- Photo and microphone buttons open a file chooser or ask for permission: not exercisable here.

No console errors from any click.

## Interactive flows, production build, device only

| Flow | Result |
|---|---|
| Jobs sheet | Opens, explains that jobs run while the app is open |
| Route sheet | Opens, "Ran on this device because ..." matches the chip |
| Omnibar ask with real typing and Enter | Pass, device answer |
| Library ask, PDF source from earlier | Pass |
| Cards: show answer | Pass |
| Practice: first question, Check, Hint 1 of 2 | Pass |
| Listen, Audio overview | Screens render; making audio needs the cloud, not run |
| Settings, Notes | Pass |
| New course page | Pass |
| Tutor "Draw this" on the device | Pass: drew after 12.5 s (it failed twice earlier today, so something merged since fixed it) |
| Teach-back | Screen loads; see finding 1 |
| Offline with the shell (service worker active, offline mode on) | Home, Today, Tutor and Notes all load from the shell; the chip reads "Offline · Device only"; a tutor question submitted offline went to the device |
| Sign-in on the Auth emulator (Google popup) | Pass; the guest comes back to the page they were on |
| Classroom with two origins: teacher makes a class and invite, learner opens it as a guest, signs in, lands back on the invite and joins | Pass; the learner sees "Your units and tests from your teacher." |

## Findings

1. **Teach-back says it will be checked in the cloud although the device was chosen.** With the Lab start switch for every kind set to Device (teachback included), the Teach-back page reads "Checked in the cloud: this device has been slow to answer." `TeachBack.tsx` takes the line from `kernel.plan(...)`, so `plan` (or the wiring that hands it the start switches) is not honouring the local switch for this kind. Likely owner: the Teach-back and Kernel start-switch sessions (#222). Repro: Lab, Device tab, developer start switches, set teachback to Device; open any concept's Teach-back page.
2. **After creating a class the Classroom page opens on Insights**, which only says "Assign a unit first", instead of Units (where the assigning happens). Small; Classroom screens.
3. The class section switcher (Units, Tests, Insights, Invite, People, Policy) is a row of buttons with `aria-pressed`, not tabs; a screen reader hears toggle buttons. Accessibility follow-up.
4. Wording: Today says "keep going" on a concept while the unit card says "Not started" and "0 of 7 concepts secure".
5. The tutor shows "Run on cloud" while the app is offline (it is the offline state's own control; unclear what it does offline). Not tried.
6. The omnibar field is absent from the top bar on Home only (the hero omnibar is there); present everywhere else. Looks intended.
7. The first load of `/snap` under heavy CPU once showed "Cloud · Gemini · 200 left" and "Signing in" in the top bar for a moment. Not reproduced on a quiet machine.
8. Account menu for a guest offers "Sign out" next to "Keep my work: sign in"; signing out as a guest removes the device's work (as the sign-in page says). Existing behaviour; mentioned because the two sit side by side.

## Not covered

Microphone and dictation, taking a photo, real cloud answers, Classroom teacher flows after the recent tab change beyond class, invite and join (the test, marks and results flow was walked earlier in the day, before the tab change), a screen reader, a real phone.
