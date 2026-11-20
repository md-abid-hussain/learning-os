# Learning OS: Design Review

**Date:** 2026-11-20 · **Status:** v1.1, for owner review
**Covers:** the [design system artifact](https://claude.ai/artifact/Lsu1u2puoCpJJJMejVhigG), the [screens canvas](https://claude.ai/artifact/WcXubk2BJ88FahYNqNsaus) and [screen-specs.md](screen-specs.md)
**Related:** [Design system and foundations](design-system.md)

Four passes ran on the finished designs, each by a reviewer that hadn't designed them: UX copy (`design:ux-copy`), accessibility against WCAG 2.1 AA (`design:accessibility-review`), a design critique (`design:design-critique`), and a handoff check of the specs (`design:design-handoff`). The designs were also checked against current web platform guidance (`modern-web-guidance`: responsive design, form factors, responsive tables, size-aware styling, dialog, dark mode). Findings were fixed in the boards, the component stylesheet and the specs, then both artifacts were republished. This document records what was found, what changed, what was deliberately left, and the decisions that need the owner.

## Summary

| Pass | Findings | Fixed in the designs | Moved into specs as rules | Left open |
|---|---|---|---|---|
| UX copy | 42 (5 high, 21 medium, 16 low) | 40 | 1 (conditional "on-device tutoring still works") | 1 (claim for notes privacy; see Decisions) |
| Accessibility (WCAG 2.1 AA) | 37 (3 blocker, 22 major, 12 minor) | 28 | 8 (roving focus, live-region wiring, progressbar roles, repeated names, toasts with actions, chart patterns, rubric heading, palette `aria-activedescendant`) | 1 (dark high-contrast theme) |
| Design critique | 28 (5 high, 17 medium, 6 low) | 24 | 2 (role-change confirmation, "To review" queue across sources) | 2 (allowance unit, Usage by batch; see Decisions) |
| Modern web guidance | 6 guides applied | All | n/a | n/a |
| Handoff check | See [Handoff check](#handoff-check) | | | |

## UX copy

The house voice was mostly followed. No exclamation marks, emoji or em-dash asides turned up in UI strings. The high findings were copy that promised more than the claims allow.

**Fixed**
- "On-device tutoring still works for everyone" (Usage, allowance reached) now says only learners with offline tutoring set up keep hints and grading on their devices. Capable devices tutor offline; the rest use the cloud, which is paused at the limit.
- The Policy row "keep on-device tutoring on" was a switch that couldn't switch. It is now static text with a lock icon, and it says what cloud-only learners lose.
- The test builder claimed grading is "instant and work offline". It now says grading runs on each learner's device when it can, otherwise in the cloud.
- The allowance banners now say the limit is advisory and give the reset date, and they include a next step.
- The upload hint "Only the text is sent" was untrue for photos and audio. It now reads "Their content is sent once to build the pack."
- Names for the same thing were unified:
  - "Join with a code" everywhere, no longer "Join a class". (Superseded by decision 13: joining is by invite link or QR code only.)
  - "Available offline" for downloaded content, so "On this device" is only ever the RunBadge label.
  - "Ask the cloud to read it" for every cloud read.
  - "Add to my cards", no longer "Save to my mistakes".
  - "Change limit" (one label).
  - "Save to library".
- The voice is now one voice. The product speaks as "we", and results are impersonal: "We're not sure about this grade", "We couldn't read that photo", "Best match". The first-person "I" read as a chatbot persona.
- Other fixes:
  - Pluralisation ("1 needs attention").
  - Phone aria-labels that announced keyboard shortcuts.
  - A forecast now carries "(estimated)".
  - An invented build duration was removed.
  - A learning-outcome guarantee ("so nothing fades") was removed.
  - Roadmap wording was removed from control labels.
  - Hard-coded capitals in pack codes are gone.

**Rule moved into the specs.** Say "On-device tutoring still works" only when this device has offline tutoring ready. Cloud-only devices see "Your downloaded packs, cards and tests still work."

## Accessibility (WCAG 2.1 AA)

Token contrast passed in all three themes before the audit (scripted check of every text, control and status pair). The audit then recomputed 70 more pairs.

**Blockers, fixed**
1. **Multiple-choice options were not reachable by keyboard.** Options now use a roving tabindex, the radiogroup is labelled by the question stem, and the stylesheet has a `.option:focus-visible` style. Check stays enabled; pressing it with no answer shows "Choose an answer first."
2. **The flashcard front hid the question behind `aria-label="Show answer"`.** The front is now a section with the question as its heading, and the flip is a real "Show answer" button.
3. **The dictation answer was an unlabelled div.** It is now a labelled, editable textbox linked to its status line.

**Major, fixed**
- **Structure and announcements**
  - A skip link and one polite status region are in every shell.
  - The rubric result and hint ladders are live regions.
  - Join errors are linked with `aria-describedby` and `role="alert"`.
  - Every screen has one h1, including the reader, ink and phone test.
  - Sheets are modal dialogs with a heading and a Close button.
  - The Doubt chat and viva transcripts are logs.
- **Not by colour alone**
  - The weak concept chip shows a visible "Weak" with an icon.
  - Compact mastery meters show their level number.
  - Filled mastery segments have an edge.
  - Answered test questions show a dot.
  - Learner-drawer answers say "Wrong" and "Unsure" in words.
- **Contrast and focus**
  - Focus rings on dark toasts and tooltips use `on-inverse-accent`.
  - Selected palette rows, menu items, segments and table rows carry a 3:1 edge.
  - Done rows no longer use opacity.
  - Dark `inverse-hover` was raised.
  - Light `border-control` was raised to `#7A8394`, so control edges hold 3:1 on `surface-3` too.
- **Reflow**: layouts now reflow by container width (see [Responsive design](#responsive-and-platform-guidance)). Below 600 px the shell switches to the phone layout even without the phone class. Buttons and list titles wrap instead of truncating.
- **Forced colours**: a `forced-colors: active` block restores selected, checked and progress states.
- **Reader and input**
  - Reader options gained line spacing (Normal, Relaxed, Loose).
  - Voice viva gained "Type my answer instead".
  - Tests gained an "Extra time" setting.
- **Nesting**: no buttons inside links (the Continue card and the guest-start cards).
- **Heatmap**: it is a `role="grid"` with a roving tabindex. Cell names include the level name, and the focus ring can't be confused with a level-4 cell.
- **Concept map and canvas**: the ink canvas is exposed as a drawing canvas with its typed alternative in its name. Route tabs are links with `aria-current`, not `role="tab"`.

**Moved into the specs as build rules.** Several problems can only be solved in code, not in a static board, so they became acceptance criteria:
- palette `aria-activedescendant` with option ids
- `role="progressbar"` on every progress bar (or native `<progress>`)
- context in repeated button names ("Start: Learn two-step equations")
- toasts with an action stay until dismissed
- chart segments separated by a gap, plus a table view for Lab
- the rubric score as a heading
- explain-bar keyboard access through focusable paragraphs
- single-key shortcuts active only while their component has focus, with a setting to turn them off

**Decided.** High contrast is a light theme only at launch; a dark one comes after launch (decision 22).

## Design critique

The critique found the AI-state thinking deep and the grading trust patterns strong. It flagged three main problems: phone layouts, unevenness at the shell level, and a pack-version story that contradicted itself.

**Fixed**
- **The phone Today plan broke at 390 px.** Rows now reflow through container queries on the stage: the title and meta sit on the first line, the concept chip and Start on the second.
- **Phone boards showed on-device tutoring that the device card said needs a desktop.** Decision 5 settled it: the phone boards are the phone web app with cloud and queued states only, and the device copy names only Chrome on a capable desktop or laptop.
- **The queue was invisible on desktop and had no screen.**
  - A desktop offline board shows the queue chip.
  - The phone offline chip shows the count ("2 waiting").
  - A new Waiting tasks board (popover on desktop, sheet on phone) lists each task with its source and a Cancel action.
- **RunBadge appeared before anything ran, and cloud-before-action was drawn four ways.**
  - RunBadge now appears only on results.
  - A new **RunHint** marks controls that will use the cloud: a cloud glyph and "Uses the cloud" in muted text.
  - RunHint is used on the palette, worked solution, Build pack, remedial pack, viva and Doubt chat.
- **"Switched to cloud" and the TraceDrawer never appeared on a screen.** There is now a grading state "Switched to cloud" with its reason. Two new boards show the TraceDrawer opened from a grade: the learner view, and the admin view with model, mode, tokens and estimated cost.
- **One primary action per screen.** First-run Today keeps the device card as the only primary. The empty plan offers the sample chapter and says that your own notes become a pack in your Personal workspace.
- **Highlighter yellow was used as decoration.** It is now limited to learner highlights, selection and streaks. Pack covers use ruled lines, hint numbers use `surface-2`, the capture frame is white, and system copy carries no highlights.
- **Device green and queued amber were used for generic progress.** Progress is primary by default. Green is kept for on-device share and the model download, amber for waiting work and an allowance at 80% or more. Draft tags are neutral.
- **Pack sub-screens lost the pack's tabs.**
  - Learn, Practice, Grade and Cards carry a pack bar with route tabs.
  - On phone, pack home shows 4 tabs plus More, with full concept names.
  - Learn on phone has a back link.
- **Doubt chat looked like a chatbot.** It is now "Questions on this page", anchored to the passage the learner asked about. The device answers first, from the pack; "Ask the cloud for more" is an explicit follow-up. Each answer can be saved to notes or made into a card. The entry point is "Ask about this" in the explain bar.
- **The Linear equations version story contradicted itself.**
  - Version 1 is published to 8A and 8B, and assignments use version 1.
  - The teacher Library shows "Published v1 · v2 draft".
  - Teacher Home's draft card is a different pack.
  - The learner "Version 2 is ready" banner lives only in the Publish states.
- **Two casts alternated through wave 2.** The medical-college boards are labelled "same flow at a medical college".
- **Teachers learned about the allowance only when Build was disabled.** The build card now says building uses the cloud once, and the remedial-pack action carries a RunHint. (Decision 6 removed the allowance figure: teachers see no allowance figures.)
- **Test taking had easy exits.** A test bar (title, sync, timer, Exit test) replaces the status bar. The question navigator is a grid of 44 px buttons.
- **Flagged-answer review hid the device's suggestion.** The suggested grade is printed ("1 of 2"), the mark control starts unselected, there are 0, 1 and 2 keyboard keys, and filters cover Tests and Practice.
- **Usage**:
  - The estimated saving against cloud-only is the lead stat.
  - The allowance meter is neutral below 80%.
  - Hybrid Lab was a tab on Usage. (Decision 10: it is a demo page reached from Usage by "How this was measured".)
  - Lab shows all four quality bars from the eval thresholds.
- **Gaps**: new boards for onboarding steps 1 and 3, dark Learn and Insights, and Members on phone.
- **Small fixes**:
  - One RunBadge on the Snap hints header instead of one per hint.
  - Answer-mode order is Type · Write · Speak everywhere.
  - The explain sheet uses a segmented control.
  - The Snap photo now matches the equation it claims to read.
  - The owner dock drops labels on short windows.
  - `mastery-4` is darker than primary indigo, so a mastered cell no longer looks like a button.

**Moved into the specs.** Role changes in Members ask for confirmation. One "To review" queue gathers flagged test answers, practice answers sent to a teacher, and device-only workspaces' answers; it is reached from Teacher Home.

## Responsive and platform guidance

`modern-web-guidance` was used for responsive design, form-factor adaptation, responsive tables, size-aware styling, dialogs and dark mode. Changes to `components/bundle.css`:

- **Container queries.** The stage is a named size container (`container: stage / inline-size`). Grids (`grid-2/3/4`) and the new layout splits (`split`, `split-even`, `split-side`, `split-aside`) reflow at 880 px and 560 px of stage width. A card or list therefore adapts wherever it is placed: beside a side panel, in a tablet stage or on a phone. Media queries remain only for what a container can't know: `pointer: coarse`, `prefers-reduced-motion`, `forced-colors`, and the shell switch below 600 px.
- **Touch targets.** Under `pointer: coarse`, every button, tab, option, chip and icon button is at least 44 px. RunBadges and citation chips keep their 24 px look but get a 44 px hit area from a pseudo-element.
- **Safe areas.** The phone dock and status bar pad by `env(safe-area-inset-*)`.
- **Text.** `overflow-wrap: break-word` on body and `text-wrap: pretty` on paragraphs; media never exceeds its column.
- **Tables.** `table-wrap` is focusable, scrolls in its own box, is a size container and has sticky headers. `table--stack` with `data-label` cells stacks rows in narrow containers.
- **Dialogs.** The guidance recommends native `<dialog>` and the `popover` attribute. After the owner chose shadcn/ui, overlays are built on its Radix components (Dialog, AlertDialog, Sheet, Drawer, Popover, DropdownMenu, Command) instead, which meet the same requirements: focus moves in and is contained, Escape closes, focus returns, the background is inert, there's a visible Close, and destructive confirms autofocus the safe action. The preview stylesheet keeps native-dialog rules, and they do no harm. `screen-specs.md` states which rule wins.
- **Color scheme.** Each theme sets `color-scheme`, so native controls and scrollbars follow it. The app keeps its existing `light-dark()` tokens with the media-query fallback.

## Colour system

Following the owner's direction, the palette was rebuilt on colour theory. The earlier palette (cool paper neutrals, ink-indigo, highlighter yellow) was the starting point. Each part was kept only where it passed the checks below. All values are generated by a script (OKLCH ramps, gamut clamp to sRGB, then a contrast and colour-blind check on every pair), so the numbers below are measured, not judged by eye.

**What changed and why**
- **OKLCH everywhere.** Every token is `oklch(L C h)`, so lightness steps look even and contrast can be predicted from L.
- **One neutral ramp** of 11 steps, 50 to 950, with a small constant chroma biased toward the primary hue (268). It replaces the hand-picked greys. The cool paper feel survives.
- **One primary ramp** from 50 to 950 at hue 275, with even lightness steps from 0.97 to 0.26. Ink-indigo survives. The hue moved from 266 to 275, away from the cloud blue (250), so an action never reads as a status.
- **60 · 30 · 10 distribution.** The primary is used only for actions, links, focus and the current location. Selected fills use `primary-soft` with its own foreground.
- **Status and where-it-ran colours were harmonised.**
  - The old set mixed a green, a blue and an amber of different weights. Red and amber collapsed for deuteranopia (ΔE 1.5).
  - The new set is four families: teal 180, blue 250, amber 85 and red 27. Text sits at L 0.42–0.52 with chroma 0.12 in light, and L 0.72–0.86 with chroma 0.10 in dark.
  - The hues were chosen by search. The worst pair under protanopia and deuteranopia simulation is ΔE 10.6, above the target of 8.
  - Each where-it-ran colour shares a family with a status: on this device with success, cloud with info, waiting with warning. That keeps the total hue count at four.
- **Device and cloud chart colours.** These two sit side by side in the Usage chart, and the badge text colours were too close for chart marks (ΔE 13.9). They got their own pair, `chart-device` and `chart-cloud`, at about ΔE 20 in both themes.
- **Charts** use a validated categorical scale, `chart-1` to `chart-5`: worst adjacent colour-blind ΔE 9.7 in light and 9.0 in dark, and normal-vision floor 23.9 and 17.3. The yellow slot is below 3:1 on light, so every chart carries labels and a table view.
- **Mastery** moved to its own sequential violet scale (hue 305). It previously reused the action indigo, which made a mastered cell look like a button.
- **Highlighter yellow** survives only as the learner's own mark and selection. It no longer appears on pack covers, hint numbers or any decoration.
- **Dark theme**, derived rather than inverted:
  - Chroma is lower: primary drops from 0.20 to 0.12 and status from 0.12 to 0.10.
  - Surfaces get lighter with elevation: background 0.165, card 0.205, popover 0.245.
  - Every pair was measured again.
- **Contrast.** All 52 text and UI pairs pass WCAG 2.1 AA in light and dark, for both palettes. The table is in [design-system.md §3.1](design-system.md#31-colour). The high-contrast theme holds 7:1 on every text pair.
- **Type.** The type now uses one modular scale (1.2 from 14: 12, 14, 17, 20, 24, 29, 35) and three weights (400, 500, 600). The 13, 15, 16, 18, 22, 30 and 36 px sizes and the 700 weight were removed.
- **Spacing.** Spacing is snapped to the 4/8 grid, and the 2 px token was removed.
- **No decoration.** The skeleton shimmer gradient and the ruled pack covers were removed. Skeletons now pulse in opacity. The ruled lines on the ink canvas stay, because they help handwriting.

**Palette decision.** The canvas has a Palette decision page. It shows the recommended **Ink** palette and the **Graphite** alternative, a near-black primary that leaves colour only to meaning. Both are shown on learner Today and teacher Insights, in light and dark. Both pass every contrast check.
- I recommend Ink. It is recognisable, the action colour never reads as a status, and it keeps the study-desk identity.
- Graphite is quieter and more neutral, but more generic.

Everything else is designed in Ink. Switching to Graphite changes only the theme block.

## shadcn/ui, lucide and Firebase additions

- **One UI library.** Every design-system component is mapped to a shadcn/ui base, or marked hand-built, in [design-system.md §4.1](design-system.md#41-core-set-and-their-shadcnui-bases).
  - Seven components are hand-built: InkCanvas, DictationField, StreamText, HintLadder, FlashCard, MasteryMeter and the concept map.
  - These have partial bases: UploadDropzone, StepProgress, Heatmap, AudioPlayer, ReaderBlock's explain bar, the phone dock and the status bar.
  - The theme is expressed as a shadcn theme with the standard variables, the chart and sidebar variables, `--radius` and the product tokens. It is a paste-ready Tailwind v4 block in [§3.5](design-system.md#35-shadcnui-theme-paste-into-appswebsrcindexcss).
  - Each screen spec lists its own install command.
- **lucide icons.** The boards and previews now draw from lucide (lucide-static 0.460.0, ISC). The build uses `lucide-react`. The Google sign-in mark has to come from Google's branding guidelines.
- **Live rooms.** Live rooms run on Firebase Realtime Database, with presence through `onDisconnect()` and a live group quiz. The new Wave 7 page has:
  - join from Today, by invite link or by QR code
  - the host lobby with presence, question, reveal and final leaderboard on desktop
  - the participant equivalents on phone
  - states for live rooms at capacity, host left, reconnecting, offline, link not valid, room full (40 per room), joined late, room ended and time's up

  Results are saved as normal study events when the room ends. Nothing in a live room is AI, so it shows no RunBadge. Spec: S7.4.
- **Measured speed.** Usage and savings gained a Measured speed card. It shows the on-device share beside the median and 90th-percentile time to first word for on-device and cloud answers, from Performance Monitoring. The footnote now separates estimates (counts, costs) from measurements (speeds).
- **Prompt experiments.** These use Remote Config and Analytics and have no user-facing screen. Firebase A/B Testing doesn't support web apps, so nothing was designed for it.

## Spec gaps found while writing the specs

The four spec writers listed every place where the boards and the specs disagree, or where a state had no board. Board-level ones were fixed: route tabs became links, RunHints were put on cloud actions, h1s were added on phone, the Listen controls and onboarding copy were aligned, and phone back links were added. The rest are in the specs, marked "(new, not on a board)", or listed below.

## Not fully designed

- **Waves 6–7 key screens.** Listen, Doubt chat, Research, Voice viva, Hybrid Lab and the extension each have their main screen and a states board. They don't have:
  - a full phone Listen player
  - a phone layout for Doubt chat or Viva
  - Research and Viva start screens and policy-off states
  - a Lab empty state
  - the extension Quiz flow and its offline behaviour
- **Android.** Not designed now (decision 5). When it is, it uses the Firebase AI Logic Android SDK (decision 21). Share-sheet capture is not designed.
- **Plan.** Key screen only. Billing is undecided.
- **Not drawn anywhere:**
  - "Create a workspace"
  - new batch, the batch actions menu and the Packs and Teachers tabs in Batches
  - the test Schedule dialog and the Tests list
  - the Invites tab
  - Settings › Account and Settings › Reader
  - Paste text in Pack Builder
  - editing and deleting notes
  - teacher Pack Builder on phone
  - Planner on phone and tablet
  - per-learner extra time in Batches
- **Tablet layouts are drawn only where the layout changes most:** Today, Today first run, Add sources, Insights and Ink. Elsewhere the container rules in the stylesheet define tablet behaviour.
- **Boards that still draw an overlay as a `div role="dialog"`.** Build these as shadcn components, per the specs.

## Handoff check

Run with `design:design-handoff` by a fresh reviewer over all 53 sections and a spot check of the boards. **Verdict: ready with gaps.** Every section fills every template field. The boards checked match the spec copy. Waves 1–3 and most of wave 4 can be built screen by screen.

**Fixed after the check**
- **Stylesheet.** The app stylesheet is the shadcn theme in design-system.md §3.5. `bundle.css` is a reference only. The theme now carries the type scale, elevation and motion as Tailwind tokens.
- **Overlays.** One rule: Radix overlays, with the behaviour criteria in the specs header taking precedence over any per-screen "native `<dialog>`" wording.
- **Focus ring.** It is full opacity, 2 px wide with a 2 px offset. Installed shadcn components swap `ring-ring/50` for `ring-ring`.
- **High contrast.** The theme block now includes a `.contrast` set, chosen in Settings › Reader.
- **Mastery to action.** One rule for every screen: level 0–1 Learn, level 2 Practise, level 3–4 Review.
- **Usage tabs.** They are links with `aria-current`.

**Still open (needs design before those screens are built)**

| Screen | Gap |
|---|---|
| Tests list (`/w/:wid/tests`) and the Schedule dialog | No section: the list, statuses, schedule validation and time zone, editing or cancelling a scheduled test, and where learners open released results |
| S4.2 Batches | Packs and Teachers tabs, New batch, the batch and learner action menus, and per-learner extra time (S4.5 and S4.6 depend on it) |
| Settings, Create workspace | Settings landing, Account and Reader pages, the single-key shortcuts setting, and the Create workspace flow |
| Teacher pack page | Route and layout for the Published card and Version history (S2.6), separate from the learner's pack home |
| S3.5 Practice landing | What `/practice` shows without a set ID, and which set a concept's Practise button opens |
| Shell | "Not found" and "No access" states (removed workspace, deleted pack, member removed mid-session) |
| S3.8 Snap & Solve | Camera denied, no camera, camera error, and the desktop capture layout |
| S4.1, S4.2, S4.4, S4.8 | A shared "couldn't load" state for a first offline open with an empty cache, or a failed read |
| Offline server-gated actions | One pattern: disable with a hint, or stay enabled with a toast. Sections differ (S1.2, S1.4, S2.6 and wave 4) |
| Shortcuts | Scope S4.7's 0/1/2 keys to the marks control; decide Ctrl+Space inside a dictation field in the palette, with a fallback chord (Ctrl+Space switches input language on some systems); change the extension's Alt+E, which opens Chrome's menu on Windows |
| Role redirects | No pure Admin (decision 18). Still needed: the redirect for a Teacher opening admin routes |
| S7.4 Live rooms | The points and streak formula, the host setting options, the "Start a live quiz" entry points in Assignments, Batches and Practice (live rooms now use `/live/…` links, so they no longer collide with workspace invites) |
| S6.1–S6.4, S7.1–S7.3 | Key screens only. Each lists "Still to decide in the build session"; treat them as out of scope for builds that make no design decisions until those items are designed |

**Sensible defaults a build session may take.** The handoff report lists ten, such as setting the shadcn sidebar icon width to 84 px, self-hosting and precaching the four fonts, and using opacity fades of 120 ms or less under reduced motion. Follow them unless the owner says otherwise.


## Decisions

The owner decided all 22 questions raised in the first round. Each line gives the outcome and what changed in the boards, specs and design system.

| # | Topic | Decision | What changed |
|---|---|---|---|
| 1 | Palette | Ink, provisional. Keep the comparison page. | Nothing yet. Final confirmation is still open (below). |
| 2 | Overlays | shadcn Radix overlays everywhere, including Command. | The specs drop native `<dialog>` and `popover` criteria. One behaviour criterion in the specs header covers every overlay. |
| 3 | Live room capacity | Accept the 100-connection total. Cap each room at 40, with a clear full state. | New "This room is full" state; the global state is now "Live rooms busy". The host lobby says "up to 40 per room". |
| 4 | Name | Keep "Learning OS". | None. |
| 5 | Phone boards | They are the phone web app: cloud and queued states, no on-device tutoring. Android is not designed now. | Every phone board now shows Cloud or "Will run when online" badges. Today on phone gets a "Tutoring on this phone uses the cloud" card, and Snap & Solve offline on phone queues the photo. Unsupported-device copy no longer mentions Android. |
| 6 | Allowance unit | Cloud tasks plus the on-device share. Currency estimates only for Owners and Admins, as "[est.]". Teachers see no allowance figures. | Removed "72% of this month's cloud allowance" from the pack build screen. Policy now reads "[N] cloud tasks a month", and the Usage footnote says who sees money figures. |
| 7 | Graded tests | MCQ and numeric are marked exactly, with no AI. Written answers get a provisional on-device mark, and the teacher confirms every counting mark. Practice stays on-device. | The test builder and the submitted-offline copy are rewritten. The review screen is now "Marks to confirm". Teacher home and Insights count marks to confirm. |
| 8 | Languages | English at launch. Other languages use the cloud, and the app says so plainly. | Copy now reads "On-device answers are in English. Other languages use the cloud." |
| 9 | Doubt scope | No free multi-turn chat. Questions are anchored to a passage, with follow-ups in that thread. | Input reads "Ask a follow-up about this passage". |
| 10 | Hybrid Lab | A demo and judging surface, not a customer feature. It is reached from Usage via "How this was measured". | Removed the Usage tabs and added the link under Measured speed. The Lab gets "Back to Usage" and a banner that says what it is. |
| 11 | Sharing | Default "Batches I choose". "Anyone with the link" is off unless the owner enables it in Policy. | The publish option is disabled with a hint. New Policy switch "Allow sharing packs by link", off by default. "Copy share link" is removed. |
| 12 | First run in an org workspace | Confirmed as designed. | None. |
| 13 | Joining | Links and QR codes only. No typed short codes. | Join dialog, phone sheet, workspace menu, sign-in and Today copy now use invite links. Batches shows an invite link with a QR code. Live rooms use a `/live/…` link and QR; the code field is gone and "Code not found" is now "Link not valid". |
| 14 | Guest upgrade | Confirmed as designed. | None. |
| 15 | Dictation | Cloud transcription through Firebase AI Logic, then on-device clean-up. Browser speech input is an optional switch, off unless organisers approve. Design the offline state. | New Transcribing, Offline and Recorded-offline states. Listening shows no live words. Done carries both badges. The 60-second long-recording rule is gone. |
| 16 | First-word target | 3 s on a capable device when warm, with a status message within 0.4 s. | Every 1.5 s target is replaced, including the Lab tile and the Usage note. |
| 17 | Limits | Warn at 80%, pause at 100%. Confirmed. | None. |
| 18 | Admin role | No pure Admin. One role per person, and an Admin can do everything a Teacher can. | Navigation shows "Owner or Admin (teacher + admin)" only. The pure-Admin dock is removed from the specs. |
| 19 | Notes privacy | "Teachers don't see your notes" stays. A claim is being registered in the main checkout. | Copy unchanged. |
| 20 | Extension signed out | On-device only. With no local model, ask the person to sign in; guest sign-in is allowed. | New "Sign in to explain this" state with Sign in and Continue as a guest. |
| 21 | Android route | Firebase AI Logic Android SDK, not ML Kit. | Recorded for when Android is designed. |
| 22 | Dark high contrast | After launch. | Only the light high-contrast theme ships at launch. |

### Push-backs (both accepted)

- **"Every AI result carries a badge."** I applied this to results produced at study time. Pack content written when the pack was built (pack hints, the three explanation levels) carries no badge, because nothing ran when the learner opened it. Badging it as "Cloud" would teach learners that hints cost cloud calls, which undercuts the thesis. The build-time origin is shown once, on the teacher's review panel ("Built once, for every learner"). If you want build-time content badged too, it's a one-line change in the specs.
- **"Offline is a normal, calm state" and banners.** The v0 foundations asked for a banner on the first offline screen. I dropped it on study screens, where nothing is blocked, and kept the status chip. A banner every time the train enters a tunnel stops being calm. Banners remain where an action is blocked (building a pack, cloud extras).
- Outcome: only results produced at study time carry a RunBadge. Build-time content shows its origin once, on the teacher's review panel. Study screens show no offline banner, only the status chip.

## Open questions

1. **Final palette confirmation.** Ink is provisional. Switching to Graphite changes only the theme block (`palette-alt.css` on the canvas shows it).
2. **Name and logo.** "Learning OS" is kept for now. The logo is still a placeholder: a plain ink square with a highlighter stroke.
