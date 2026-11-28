# Learning OS: Screen Specs

**Date:** 2026-11-20 · **Status:** v1.2, owner decisions applied
**Related:** [Design system and foundations](design-system.md) · [Design review](review.md) · [System design](../architecture/system-design.md) · [Feature map](../../design/feature-map.html)

**Artifacts**
- Screens canvas: https://claude.ai/artifact/WcXubk2BJ88FahYNqNsaus (board names below are the artboard file names on the canvas, without `.dc.html`)
- Design system: https://claude.ai/artifact/Lsu1u2puoCpJJJMejVhigG (component names below are its card names)

One section per screen. Each says who sees it, its route, its wave and priority, its layout regions, the components it uses, every state with what triggers it and its exact copy, keyboard behaviour, and acceptance criteria a build session can verify. Copy in quotes is final unless marked "(new, not on a board)". Names, numbers and dates on the boards are sample data. Values in [BRACKETS] are decided later.

## How to use this document

**Build on shadcn/ui.** Each screen's table has a "shadcn/ui" row with the install command (run in `apps/web`) and the hand-built pieces. The mapping from design-system components to shadcn bases is in [design-system.md §4.1](design-system.md#41-core-set-and-their-shadcnui-bases); the theme block to paste is in [§3.5](design-system.md#35-shadcnui-theme-paste-into-appswebsrcindexcss). Icons are `lucide-react`.

**Overlays.** Where an acceptance criterion says native `<dialog>`, `showModal()` or the `popover` attribute, build it with the shadcn Radix component instead (Dialog, AlertDialog, Sheet, Drawer, Popover, DropdownMenu, Command): the owner chose Radix overlays everywhere (decision 2), and this takes precedence over any older wording. The criterion is met when focus moves in and is contained, Escape closes, focus returns to the trigger, the background is inert, there is a visible Close, and destructive confirms autofocus the safe action.

**Palette.** Boards and specs use the Ink palette (the owner's provisional choice; final confirmation is still open). If the owner picks the Graphite alternative (see the Palette decision page on the canvas), only the theme block changes; no screen spec changes.

**Colour names.** Some specs mention colour tokens by their earlier names. Read them as: `surface` → `card`, `surface-2` → `muted`, `surface-3` → `muted-strong`, `surface-hover` → `accent`, `bg` → `background`, `text` → `foreground`, `text-muted` → `muted-foreground`, `border-control` → `input`, `focus` → `ring`, `danger` → `destructive`.


1. Build with shadcn/ui and the theme block in design-system.md §3.5 (the app stylesheet). The design system artifact's `components/bundle.css` shows how every state looks; it is a reference, not a stylesheet to ship. Don't restyle components per screen. The colour palette is Ink; it is provisional until the owner confirms it.
2. Every AI call goes through `kernel.run` or `kernel.stream` (see [system design §2.3](../architecture/system-design.md)). Map the returned trace to a RunBadge: `target: device` → "On this device", `target: cloud` → "Cloud", `fellBack: true` → "Switched to cloud", queued job → "Will run when online".
3. Build every overlay (dialogs, alert dialogs, sheets, menus, popovers and the Command palette) from the shadcn Radix components. Don't use native `<dialog>`, `showModal()` or the `popover` attribute.
4. Phones use the phone web app, with no on-device model. Phone layouts show cloud and queued states only: RunBadge "Cloud" online, "Will run when online" offline.
5. Test every screen in these conditions before calling it done: online with a ready local model; online with no local model (cloud only); offline with a local model; offline with no local model; workspace cloud allowance reached; phone width (390 px, cloud and queued only); 200% zoom; keyboard only; screen reader (NVDA or VoiceOver) for the live regions; dark theme and light high contrast (dark high contrast comes after launch); reduced motion.

**Mastery to action (one rule, used by Pack home, Progress, Today and the concept map).** Level 0–1: "Learn". Level 2: "Practise". Level 3–4: "Review". Where a board shows a different label (W3-Progress), this rule wins.

## Routes and layout

The web app uses path routes scoped by workspace, `/w/:wid/...`; signed-out routes have no prefix. Overlays (palette, dialogs, sheets, panels) keep the route underneath and add a query parameter so Back closes them. Boards are drawn at desktop 1440 × 900, tablet 834 × 1112 (portrait) or 1180 × 820 (landscape), and phone 390 × 844. Layouts switch at 600 px and 1024 px.

| Area | Route |
|---|---|
| Sign in | `/sign-in`, email link landing `/sign-in/finish` |
| Guest start | `/w/:wid/welcome` |
| Join with an invite link | dialog on any route (`?join=1`), or the invite link `/join/:token` |
| Today, Library, Snap & Solve, Notes, Planner, Progress | `/w/:wid/today`, `/library`, `/snap`, `/notes`, `/planner`, `/progress` |
| Onboarding | `/w/:wid/onboarding/:step` (`device`, `goal`, `quick-check`, `start`) |
| Pack home and tabs | `/w/:wid/packs/:packId` and `/learn/:conceptId`, `/practice/:setId?`, `/cards`, `/map`, `/listen` |
| Settings | `/settings/device`, `/settings/account`, `/settings/reader` |
| Pack Builder | `/w/:wid/builder/new`, `/builder/:packId/build`, `/builder/:packId/review/:itemType/:itemId`, publish `?publish=1` |
| Teacher | `/w/:wid/home`, `/batches/:batchId?`, `/assignments` (`?assign=1`), `/insights?batch=&pack=`, `/tests`, `/tests/new`, `/tests/:testId/review` |
| Learner tests | `/w/:wid/tests/:testId/take` (focus layout) |
| Admin | `/w/:wid/members` (`?invite=1`), `/usage`, `/usage/lab` (Hybrid Lab, reached from Usage), `/policy`, `/plan` |
| Live rooms | host `/w/:wid/live/:roomId`, participant `/w/:wid/live/:roomId/play`, join link `/live/:token` |
| Cloud extras | `/w/:wid/research`, `/viva/:packId`; Doubt chat is the panel `?panel=ask` on a Learn route |
| Live rooms | Host `/w/:wid/live/:roomId`, participant `/w/:wid/live/:roomId/play`, join link `/live/:code` |
| Extension | `apps/extension` side panel |

## Screens by wave

> **As built.** Screens as they behave in `apps/app` today, including those with no section below (Classroom, Lab, the Gemma 4 check, the route error screen, the guest-move dialog, the notices), are in [Wave 8](#wave-8--as-built-in-appsapp-md-292) at the end, with the flags the owner still has to decide.

| ID | Screen | Wave | Who | Boards |
|---|---|---|---|---|
| [S1.1](#s11-sign-in) | Sign in | 1 | Everyone who is signed out (no saved session on this device) | `W1-SignIn`, `W1-SignIn-Phone`, `W1-SignIn-States` (cells "Email link sent", "Link expired or used", "Google sign-in didn't finish", "Offline at first sign-in") |
| [S1.2](#s12-keep-your-work-guest-upgrade) | Keep your work (guest upgrade) | 1 | Guests (anonymous accounts) | `W1-SignIn-States` (cells "Guest: keep your work", "Guest: account already exists") |
| [S1.3](#s13-guest-start) | Guest start | 1 | Guests, in their Personal workspace (learner dock) | `W1-GuestStart` |
| [S1.4](#s14-join-with-an-invite-link) | Join with an invite link | 1 | Any signed-in person who opens an invite link, scans an invite QR code, or chooses "Join with an invite link"; signed-out people who open an invite link go through S1.1 first | `W1-Join` ("Join from an invite link · desktop"), `W1-Join-Phone`, `W1-Join-States` |
| [S1.5](#s15-workspace-switcher) | Workspace switcher | 1 | Every signed-in person | `W1-Workspaces`, `W1-Workspaces-Phone`, `W1-Workspaces-States` |
| [S1.6](#s16-today-first-run) | Today, first run | 1 | Learners (any workspace) with no plan yet: no assigned packs and no packs of their own | `W1-TodayEmpty`, `W1-TodayEmpty-Tablet`, `W1-TodayEmpty-Phone` |
| [S1.7](#s17-command-palette) | Command palette | 1 | Every signed-in person, on every shell screen | `W1-Palette`, `W1-Palette-Phone`, `W1-Palette-States` |
| [S1.8](#s18-device-readiness) | Device readiness | 1 | Every signed-in person, for the device they are on | `W1-Device`, `W1-Device-States`; the same ModelStatus card on S1.6 Today first run; onboarding device step `W3-Onboard-Device` |
| [S1.9](#s19-app-shell-and-navigation-by-role) | App shell and navigation by role | 1 | Every signed-in person, on every `/w/:wid/...` and `/settings/...` route except focus layouts (tests, onboarding) | `W1-Navigation`, plus the Dock and StatusBar on every board (Dock, StatusBar, sync chip, ModelStatus chip, QueueIndicator, account button, skip link to the stage, `#sr-status` live region); waiting tasks in `W1-Queue` (S1.10) |
| [S1.10](#s110-waiting-tasks) | Waiting tasks | 1 | Anyone with cloud tasks waiting on this device: learners (worked solutions, cloud checks, research) and teachers (builds, regenerations) | `W1-Queue` (desktop popover from the queue chip, phone sheet from the offline chip, chip states for back online and after 5 failed tries, the done Toast); the running and failed rows are from the QueueIndicator component card |
| [S2.1](#s21-new-pack-add-sources) | New pack: add sources | 2 | Teachers (group or organisation workspace) and anyone in their Personal workspace (from Library "Add sources", Today "Add your own notes", Guest start) | `W2-AddSources`, `W2-AddSources-Tablet`, `W2-AddSources-States` (includes the on-device Quick outline panel) |
| [S2.2](#s22-build-progress) | Build progress | 2 | The teacher (or Personal-workspace owner) who started the build | `W2-Build` (titled "same flow at a medical college": sample pack Cardiac output and its regulation), `W2-Build-States` |
| [S2.3](#s23-pack-review-concept-editor) | Pack review: concept editor | 2 | Teachers and Personal-workspace owners reviewing a draft version | `W2-Review-Concept` (includes the outline nav and Checks panel shared by S2.3–S2.5) |
| [S2.4](#s24-pack-review-question-editor) | Pack review: question editor | 2 | Teachers and Personal-workspace owners reviewing a draft version | `W2-Review-Question` |
| [S2.5](#s25-pack-review-diagram-editor) | Pack review: diagram editor | 2 | Teachers and Personal-workspace owners reviewing a draft version | `W2-Review-Diagram` (titled "medical college pack") |
| [S2.6](#s26-publish-and-versions) | Publish and versions | 2 | Teachers and Personal-workspace owners (publish); learners see the new-version Banner (S2.7) | `W2-Publish`, `W2-Publish-States` |
| [S2.7](#s27-library) | Library | 2 | All roles (teacher view for Teacher/Owner; learner view for Learner; Personal workspace uses the learner view plus "Add sources") | `W2-Library-Teacher`, `W2-Library-Learner`, `W2-Library-Phone`, `W2-Library-States` |
| [S3.1](#s31-today) | Today | 3 | Learner (any workspace) | `W3-Today`, `W3-Today-Tablet`, `W3-Today-Phone`, `W3-Today-Offline`, `W3-Today-States` |
| [S3.2](#s32-onboarding-device-goal-and-starting-point) | Onboarding: device, goal and starting point | 3 | Learner, first time they open a workspace that has at least one pack, or after "Change goal" (see S3.10) | `W3-Onboard-Device`, `W3-Onboard-Goal`, `W3-Onboard-QuickCheck`, `W3-Onboard-Diagnostic`; the device step's other ModelStatus states come from S1.8 (`W1-Device`, `W1-Device-States`) |
| [S3.3](#s33-pack-home) | Pack home | 3 | Learner (any workspace) with the pack in their Library | `W3-PackHome`, `W3-PackHome-Phone` |
| [S3.4](#s34-learn-reader-and-explain) | Learn (reader and explain) | 3 | Learner (any workspace) | `W3-Learn`, `W3-Learn-Dark`, `W3-Learn-Phone`, `W3-Learn-States` |
| [S3.5](#s35-practice-question-and-hints) | Practice: question and hints | 3 | Learner (any workspace) | `W3-Practice`, `W3-Practice-Phone` |
| [S3.6](#s36-practice-written-answer-graded) | Practice: written answer graded | 3 | Learner (any workspace); the admin TraceDrawer rows are seen by owners and admins | `W3-Grade`, `W3-Grade-States`, `W3-Trace` (learner TraceDrawer), `W3-Trace-Admin` (admin TraceDrawer) |
| [S3.7](#s37-cards) | Cards | 3 | Learner (any workspace) | `W3-Cards`, `W3-Cards-Phone`, `W3-Cards-States` |
| [S3.8](#s38-snap-solve) | Snap & Solve | 3 | Learner (any workspace) | `W3-Snap-Capture`, `W3-Snap`, `W3-Snap-Solution`, `W3-Snap-Phone`, `W3-Snap-States` |
| [S3.9](#s39-progress) | Progress | 3 | Learner (any workspace) | `W3-Progress`, `W3-Progress-Phone` |
| [S3.10](#s310-planner) | Planner | 3 | Learner (any workspace) | `W3-Planner` |
| [S3.11](#s311-notes) | Notes | 3 | Learner (any workspace); teachers in the workspace don't see them | `W3-Notes`, `W3-Notes-Empty` |
| [S4.1](#s41-teacher-home) | Teacher home | 4 | Teacher, Admin, Owner (organisation or group workspace) | `W4-TeacherHome` |
| [S4.2](#s42-batches) | Batches | 4 | Teacher (batches they teach), Admin and Owner (all batches) | `W4-Batches` |
| [S4.3](#s43-assignments-and-assigning-a-pack) | Assignments and assigning a pack | 4 | Teacher, Admin, Owner | `W4-Assignments`, `W4-Assign` |
| [S4.4](#s44-insights) | Insights | 4 | Teacher, Admin, Owner | `W4-Insights`, `W4-Insights-Tablet`, `W4-Insights-Phone`, `W4-Insights-Dark`, `W4-Insights-States` |
| [S4.5](#s45-test-builder) | Test builder | 4 | Teacher, Admin, Owner | `W4-TestBuilder` |
| [S4.6](#s46-test-taking) | Test taking | 4 | Learner in a batch the test is scheduled for | `W4-TestTaking`, `W4-TestTaking-Phone`, `W4-TestTaking-States` |
| [S4.7](#s47-marks-to-confirm) | Marks to confirm | 4 | Teacher of the batches the answers come from, Admin, Owner | `W4-TestReview` |
| [S4.8](#s48-usage-and-savings) | Usage and savings | 4 | Owner, Admin | `W4-Usage`, `W4-Usage-Phone`, `W4-Usage-States` |
| [S4.9](#s49-members-and-invites) | Members and invites | 4 | Owner, Admin | `W4-Members`, `W4-Members-Phone`, `W4-Invite`, `W4-Members-States` |
| [S4.10](#s410-policy) | Policy | 4 | Owner, Admin | `W4-Policy` |
| [S4.11](#s411-plan) | Plan | 4 | Owner, Admin | `W4-Plan` |
| [S5.1](#s51-ink-canvas-answer) | Ink canvas answer | 5 | Learner (any workspace). Teachers get the same canvas where they draw (sketch to clean diagram, wave 6). | `W5-Ink`, `W5-Ink-Read`, `W5-Ink-Graded`, `W5-Ink-Phone`, `W5-Ink-States` |
| [S5.2](#s52-smart-dictation) | Smart dictation | 5 | Everyone (any role, any workspace), in any text field that takes free text. | `W5-Dictation`, `W5-Dictation-Phone`, `W5-Dictation-States` |
| [S5.3](#s53-voice-commands) | Voice commands | 5 | Everyone with the command palette (all roles). | `W5-Voice` |
| [S5.4](#s54-teach-back) | Teach-back | 5 | Learner (any workspace) | `W5-TeachBack`, `W5-TeachBack-States` |
| [S5.5](#s55-concept-map) | Concept map | 5 | Learner (any workspace) | `W5-ConceptMap`, `W5-ConceptMap-Phone` |
| [S5.6](#s56-source-citations) | Source citations | 5 | Learner (any workspace) | Citation chips in `W3-Learn` and `W3-Learn-Phone` (S3.4), "Source citation" cell in `W3-Learn-States`; chips also appear in Notes (`W3` notes) and in Doubt chat answers (`W6-Doubt`). |
| [S6.1](#s61-listen) | Listen | 6 | Learner (any workspace). Teachers generate the audio in Pack Builder. | `W6-Listen`, `W6-Listen-Phone`, "Audio not downloaded" cell in `W6-States` |
| [S6.2](#s62-doubt-chat) | Doubt chat | 6 | Learner (any workspace) | `W6-Doubt`; entry point "Ask about this" in the explain bar of `W3-Learn`; "Doubt chat, offline" and "Allowance reached" cells in `W6-States` |
| [S6.3](#s63-research) | Research | 6 | Learner (any workspace, where workspace policy allows cloud use) | `W6-Research`, "Research, offline" and "Allowance reached" cells in `W6-States` |
| [S6.4](#s64-voice-viva) | Voice viva | 6 | Learner (any workspace, online only) | `W6-Viva`, "Voice viva, offline" and "Viva feedback" cells in `W6-States` |
| [S7.1](#s71-hybrid-lab) | Hybrid Lab | 7 | Workspace Owner and Admin, through Usage. A demo and judging surface, not a customer feature. Demo access for judges is undecided. | `W7-Lab`; the entry link "How this was measured" sits under Measured speed on `W4-Usage` |
| [S7.2](#s72-chrome-extension-side-panel) | Chrome extension side panel | 7 | Anyone with the extension. Signed out, Explain works on this device only. Quiz me and Save to library need sign-in; guest sign-in is allowed. | `W7-Extension`, `W7-Extension-States` |
| [S7.3](#s73-android) | Android | 7 | Nobody yet. The Android app is not designed now. | None |
| [S7.4](#s74-live-rooms-live-group-quiz) | Live rooms: live group quiz | 7 | Host: Teacher (or Owner/Admin who teaches). Participants: Learners in the batch (from Today), and anyone else who scans the room's QR code or opens its join link. Up to 40 people per room | `W7-Live-HostLobby`, `W7-Live-HostQuestion`, `W7-Live-HostReveal`, `W7-Live-HostFinal`, `W7-Live-Join`, `W7-Live-PLobby`, `W7-Live-PQuestion`, `W7-Live-PReveal`, `W7-Live-PFinal`, `W7-Live-States` |

Screens not fully designed are listed in [review.md](review.md#not-fully-designed).

---

## Wave 1 · Foundations

### S1.1 Sign in

| | |
|---|---|
| Boards | `W1-SignIn`, `W1-SignIn-Phone`, `W1-SignIn-States` (cells "Email link sent", "Link expired or used", "Google sign-in didn't finish", "Offline at first sign-in") |
| Who sees it | Everyone who is signed out (no saved session on this device) |
| Route | `/sign-in`; email link landing `/sign-in/finish` |
| Wave · priority | 1 · Must (from the feature map: Sign-in: Google, email link, guest upgrade) |
| Purpose | Get a person into a workspace with Google, an email link, or as a guest. Explain in one screen what the product does and that it works offline. |
| shadcn/ui | `pnpm dlx shadcn@latest add card button field input label form alert separator spinner sonner`. Hand-built: product mark, pitch list. |

**Layout regions**
- Desktop (1440 × 900): two equal columns inside one `<main>` landmark, no shell (no dock, no status bar, no skip link). Left column: `surface` background with a `border` hairline on its right edge, content centred with 64 px padding: the pitch (mark 48 × 48, `t-display` headline, three bullets, max width 520 px). Right column: sign-in Card 400 px wide, centred, 28 px padding, with the terms line underneath (max width 400 px, centred, `tiny muted`).
- Tablet: same two columns as desktop (no tablet board; the 600–1024 px range keeps the desktop arrangement while both columns fit, otherwise stacks as phone).
- Phone (390 × 844): single scrolling column, 32 px top padding, 16 px side gutters, 24 px gaps: mark 40 × 40, headline (26/34, not `t-display`), then the sign-in Card at full width (358 px). The three pitch bullets are not shown on phone.
- The state cells (email sent, link expired, Google failed, offline) replace the sign-in Card in the same position at the same width.

**Components**: Card, Button (Google: secondary, large, block, `google` icon; email: primary, large, block; guest: ghost, block), TextField (type email), Link, Banner (`warning`, `neutral`), Icon. Screen-specific: product mark (`dock__mark`, `role="img"`, accessible name "Learning OS"), pitch list, "or" divider.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Signed out, online | Sign-in Card as described in Copy. |
| Google in progress | "Continue with Google" pressed, popup open | Google Button shows its loading state (spinner, `aria-busy="true"`); other buttons stay enabled. "Signing you in…" (new, not on a board) as the button label while busy. |
| Email link sending | "Email me a sign-in link" pressed with a valid email | Email Button loading, label "Sending…" (new, not on a board). |
| Invalid email | Email empty or not an email address when "Email me a sign-in link" is pressed | Field error under Email: "Enter an email address, like you@example.com." (new, not on a board). Focus moves to the field. |
| Email link sent | Link sent | Card replaces the sign-in Card: mail icon in a round cloud-tinted tile (`run-cloud-bg` / `run-cloud`), heading "Check your email", body "We sent a sign-in link to **arjun@example.com**. Open it on this device to finish signing in." (address in `text` colour, bold), buttons "Resend link" (small, secondary) and "Use a different email" (small, ghost). |
| Finishing sign-in | `/sign-in/finish` opened from the email on the same device | Card with spinner and "Signing you in…" (new, not on a board), then redirect (see Acceptance criteria). |
| Link opened on another device | `/sign-in/finish` opened where the email was not entered | Card asks for the address again: heading "Confirm your email" and Button "Finish signing in" (new, not on a board), using the same Email field. |
| Link expired or used | `/sign-in/finish` with an expired or already-used link | Card with Banner (`warning`): title "That sign-in link has expired or was already used", text "Send yourself a new one."; then Button "Send a new link" (primary, block). |
| Google sign-in didn't finish | Popup closed, blocked or cancelled | Card with field-error line (alert icon, 13 px): "Sign-in didn't finish. Try again, or use an email link instead." then Button "Continue with Google" (secondary, block). The email part of the default card stays available below (new arrangement, not on a board). |
| Offline at first sign-in | No network and no saved session | Card with Banner (`neutral`, offline icon): title "You're offline", text "Signing in needs the internet the first time. After that, the app opens offline and your downloaded packs work on this device."; Button "Try again" (refresh icon, block). |
| Back online | Connection returns while the offline card shows | Card returns to Default automatically. |

**Copy**
- Pitch headline: "Study from your own course material, online or off."
- Pitch bullets (bold lead, then muted text): "Packs from your material." "Your teacher's notes, a PDF or a lecture become explanations, questions and hints." / "Tutoring on capable devices." "Hints, explanations and grading run on the device, so they keep working offline. Other devices use the cloud automatically." / "Progress that follows you." "Saved on this device first, then synced to your account."
- Card heading: "Sign in"; intro: "Use the same account on every device. Your packs and progress follow you."
- "Continue with Google"
- Divider text: "or"
- Field label "Email", placeholder "you@example.com"
- "Email me a sign-in link"
- "Try as a guest"; under it: "Guests can keep everything by creating an account later."
- Invite line (small, centred, plain text, not a link): "Got an invite link from your teacher? Open it on this device to join."
- Terms line (desktop): "By continuing you agree to the Terms and Privacy notice."

**Keyboard**
- Tab order: Continue with Google, Email, Email me a sign-in link, Try as a guest, then the terms line links. The invite line is text and has no Tab stop.
- Enter in the Email field submits "Email me a sign-in link".
- On a state card, focus moves to the card heading (or the Banner title when there is no heading); after "Use a different email", focus returns to the Email field with its previous value selected.

**Acceptance criteria**
- [ ] With no session, any app route redirects to `/sign-in` and keeps the original path to return to after sign-in.
- [ ] After any successful sign-in the app opens a workspace: the user's `defaultWorkspaceId` if set, else their Personal workspace, at that role's first dock item (`/w/:wid/today` for learners, `/w/:wid/home` for teachers). If they arrived from an invite link (`/join/:token`), the confirm dialog "Join <workspace>?" (S1.4) opens on top.
- [ ] "Try as a guest" signs in anonymously and opens S1.3 Guest start (`/w/:wid/welcome`) in a new Personal workspace.
- [ ] Opening an invite link while signed out shows this screen first and keeps the link; after any sign-in, including as a guest, the link is checked and S1.4 opens. The screen has no code field and no "Join" control.
- [ ] The page has exactly one `main` landmark wrapping both columns, and one `h1` (the pitch headline); the card heading "Sign in" is an `h2`.
- [ ] Email link sent: the address shown is the one typed; "Resend link" sends again and shows a Toast "Link sent again" (new, not on a board); "Use a different email" returns to Default.
- [ ] `/sign-in/finish` with an expired or used link shows the warning state; "Send a new link" sends to the stored address (or asks for it if none is stored).
- [ ] Closing or blocking the Google popup shows "Sign-in didn't finish…" and never a raw Firebase error code.
- [ ] Emulate offline with no saved session: the offline card shows; no button that needs the network is enabled except "Try again". Restoring the connection returns to Default without a reload.
- [ ] With a saved session, opening the app offline skips this screen and opens the last workspace.
- [ ] State changes (email sent, errors, offline) are announced once through a polite live region; errors use `role="alert"`.
- [ ] No AI runs on this screen, so no RunBadge appears.
- [ ] Phone: the Card is full width with 16 px gutters, and the page scrolls vertically with no horizontal page scroll at 320 px width and at 200% zoom.
- [ ] Under `pointer: coarse` every button, the Email field and the terms links have a target at least 44 px tall.
- [ ] Forced colours (Windows high contrast): the card edge, the field border, the focus ring and the Banner icon stay visible.
- [ ] Reduced motion: no transitions between the default card and state cards.

### S1.2 Keep your work (guest upgrade)

| | |
|---|---|
| Boards | `W1-SignIn-States` (cells "Guest: keep your work", "Guest: account already exists") |
| Who sees it | Guests (anonymous accounts) |
| Route | Dialog over the current route, query `?account=create` (new, not in the route table) |
| Wave · priority | 1 · Must (from the feature map: Sign-in: Google, email link, guest upgrade) |
| Purpose | Turn a guest into a full account without losing anything made on this device, by linking the anonymous account. |
| shadcn/ui | `pnpm dlx shadcn@latest add dialog drawer button tooltip field input label form alert spinner sonner`. Hand-built: none. |

**Layout regions**
- Desktop and tablet: Dialog centred over a scrim, Dialog width as in the Dialog card. Head with title and Close IconButton; body with one paragraph and two block buttons stacked.
- Phone: same content in a Sheet (Dialog becomes a Sheet below 600 px), with a visible Close button.
- "Account already exists" is a second Dialog that replaces the first one; it has no Close icon, only Cancel and the primary action in the footer.

**Components**: Dialog, Sheet (phone), Button, IconButton, Toast.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Keep your work | Guest presses "Create account" (Guest start Banner, account menu, or a guest limit message) | Dialog title "Keep your work"; body "Create an account to keep your packs and progress and use them on your other devices."; Buttons "Continue with Google" (`google` icon, block) and "Email me a sign-in link" (block); Close IconButton "Close". |
| Email path | "Email me a sign-in link" pressed | Dialog body switches to the Email field and the S1.1 "Check your email" content (same copy as S1.1). |
| Linking | Google account chosen or email link opened | Primary action in loading state, label "Saving your work…" (new, not on a board). |
| Linked | Account linked | Dialog closes; Toast "Your work is saved to your account" (new, not on a board). Guest Banner and guest limits disappear. |
| Account already exists | The chosen Google account (or email) already has an account with data | Dialog title "You already have an account"; body "arjun@example.com already has an account. Sign in to it, and we'll copy your guest packs and progress into its Personal workspace."; footer "Cancel" (ghost) and "Sign in and copy my work" (primary). |
| Copying | After "Sign in and copy my work" | Primary button loading "Copying…" (new, not on a board); Cancel disabled. |
| Copied | Copy finished | App opens the existing account's Personal workspace; Toast "Your guest work is now in your Personal workspace" (new, not on a board). |
| Didn't finish | Popup closed, link expired, network error | Same copy as S1.1 for the matching case, shown inside the Dialog body. |
| Offline | Guest opens the dialog offline | Banner (`neutral`) inside the Dialog: "You're offline" / "Creating an account needs the internet. Your work stays saved on this device." (new, not on a board); both buttons disabled. |

**Copy**
- All strings are in the states table. Close IconButton label: "Close".

**Keyboard**
- Opening moves focus to the first button ("Continue with Google"); focus is trapped in the Dialog; Escape closes "Keep your work" and returns focus to the control that opened it.
- In "You already have an account", Escape equals Cancel.

**Acceptance criteria**
- [ ] Linking uses Firebase account linking, so the guest uid, Personal workspace, packs, events and notes are unchanged after "Linked" (verify: the same pack and progress are visible before and after, without a reload).
- [ ] "Sign in and copy my work" signs into the existing account and copies the guest Personal workspace's packs and progress into that account's Personal workspace; nothing is copied into other workspaces.
- [ ] "Cancel" in "You already have an account" leaves the person signed in as the same guest with all data intact.
- [ ] After linking, the guest Banner on S1.3 no longer renders and the account menu no longer offers "Create account".
- [ ] Offline: both sign-in buttons are disabled and the offline Banner shows; going online enables them without closing the Dialog.
- [ ] Both dialogs are shadcn Dialogs (Radix): the content has `role="dialog"`, `aria-modal="true"` and `aria-labelledby` pointing to the title, all set by Radix. Focus is trapped and the page behind is hidden from assistive technology and can't be clicked while open.
- [ ] Focus returns to the opener on close.
- [ ] "You already have an account" is not destructive (Cancel keeps everything), so focus starts on "Sign in and copy my work"; Escape equals Cancel.
- [ ] Phone (below 600 px): shown as a shadcn Drawer (a Radix modal dialog) with a visible Close button, named by its heading.
- [ ] Under `pointer: coarse` buttons and Close are at least 44 px; the Sheet's bottom padding includes the safe-area inset.
- [ ] 320 px width and 200% zoom: the Dialog fits the viewport with 16 px gutters and its body scrolls; no horizontal page scroll.
- [ ] Forced colours: the Dialog edge and button outlines stay visible.
- [ ] No AI result appears here, so no RunBadge.

### S1.3 Guest start

| | |
|---|---|
| Boards | `W1-GuestStart` |
| Who sees it | Guests, in their Personal workspace (learner dock) |
| Route | `/w/:wid/welcome` |
| Wave · priority | 1 · Must (from the feature map: Sign-in: Google, email link, guest upgrade) |
| Purpose | Give a guest a first thing to study (a sample pack) or a way to add their own material, and say plainly that their work lives on this device until they create an account. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button tooltip badge kbd dropdown-menu popover drawer sonner alert card progress spinner`. Hand-built: StatusBar, phone bottom-bar Dock (from S1.9), ModelStatus (composed from `card`, `progress`, `badge`). |

**Layout regions**
- Desktop: full shell (S1.9) with learner Dock (Today current), StatusBar with workspace "Personal · Owner" and ModelStatus chip in `checking`. Stage, top to bottom: guest Banner, page head, three cards in a 3-column grid, ModelStatus card (`checking`).
- Tablet and narrow windows: same order; the card grid follows the stage width (container query on the stage): three columns at 880 px of stage width and above, two columns from 560 to 880 px (the third card wraps), one column below 560 px (no tablet board).
- Phone: single column; cards stack; the Banner action stays inside the Banner (no phone board). Phones are web-app only and run no on-device model, so the ModelStatus card is replaced by the S1.6 phone card "Tutoring on this phone uses the cloud" (new placement, not on a board).

**Components**: StatusBar, Dock, Banner (`info`, user icon), Card (interactive pack cards; dashed "add" card), Link, ModelStatus (card form), Icon.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Guest's first open | Banner, head, the three cards, ModelStatus card in its current state (board shows `checking`). |
| Device states | `kernel.status().device` changes | The ModelStatus card follows S1.8 states (same copy). |
| Offline | No connection | StatusBar shows "Offline"; sample packs open only if already downloaded; "Add sources" still opens S2.1 (the build will be queued). |
| Guest allowance reached | Guest has used the smaller cloud allowance | "Add sources" card shows the S2.1 allowance state when the build is attempted; the guest copy is "Create an account to get a bigger cloud allowance." (new, not on a board) with Button "Create account". |

**Copy**
- Banner title "You're trying this as a guest"; text "Your work is saved on this device. Create an account to keep it and use it on other devices."; action "Create account".
- Head: "What would you like to study first?"; sub "Start with a sample pack to see how it works, or add your own material."
- Sample card 1: code "Sample · Math 8", title "Linear equations", meta "School algebra · 12 concepts", link-styled text "Open sample".
- Sample card 2: code "Sample · Physiology", title "Cardiac output and its regulation", meta "Medical physiology · 9 concepts", link-styled text "Open sample".
- Add card: title "Add your own notes"; text "A PDF, slides, photos of notes or pasted text. The cloud builds a pack once; guests have a smaller cloud allowance."; link-styled text "Add sources".
- ModelStatus card heading (Checking state, an `h2`): "Checking this device…"; text "Seeing whether it can run the on-device model."

**Keyboard**
- Tab order: skip link ("Skip to content"), StatusBar, Dock, Banner action, card 1, card 2, card 3, ModelStatus card actions.
- Each card is one focusable link (Enter opens it). "Open sample" and "Add sources" are styled text inside the link, not buttons, so each card is one Tab stop.

**Acceptance criteria**
- [ ] "Open sample" opens that sample pack's home (`/w/:wid/packs/:packId`) in the guest's Personal workspace.
- [ ] "Add sources" opens S2.1 at `/w/:wid/builder/new`.
- [ ] "Create account" opens S1.2.
- [ ] The cards contain no buttons or other nested interactive elements (one `<a>` per card); screen readers announce one name per card, for example "Linear equations, School algebra, 12 concepts".
- [ ] The Banner renders only for anonymous accounts.
- [ ] ModelStatus card and chip show the same state at all times; the card heading is an `h2` under the page `h1`.
- [ ] Offline: the page renders from cache; "You're offline. On-device tutoring still works." is announced once through the shell's `#sr-status` live region. On a phone the announcement is the S1.9 phone copy instead.
- [ ] Phone: no ModelStatus card and no "Checking this device…" state; the phone cloud card shows instead.
- [ ] No AI result is on this screen, so no RunBadge.
- [ ] The card grid reflows by stage width (880 px and 560 px container breakpoints), not by viewport width, so it also reflows when a side Panel narrows the stage.
- [ ] Under `pointer: coarse` card targets and the Banner action are at least 44 px tall.
- [ ] 320 px width and 200% zoom: one column, no horizontal page scroll.
- [ ] Forced colours: card edges, the dashed add card outline and the focus ring stay visible.

### S1.4 Join with an invite link

| | |
|---|---|
| Boards | `W1-Join` ("Join from an invite link · desktop"), `W1-Join-Phone`, `W1-Join-States` |
| Who sees it | Any signed-in person who opens an invite link, scans an invite QR code, or chooses "Join with an invite link"; signed-out people who open an invite link go through S1.1 first |
| Route | The invite link `/join/:token` (signs in first if needed) opens the confirm dialog over the person's current workspace. "Join with an invite link" is a dialog on any route, opened by `?join=1` |
| Wave · priority | 1 · Must (from the feature map: Invites and roles) |
| Purpose | Join a workspace and batch from an invite link or QR code that a teacher or admin shared, after seeing exactly what you're joining, who shared it and who will see your progress. There are no typed codes. |
| shadcn/ui | `pnpm dlx shadcn@latest add dialog drawer button tooltip field input label form card avatar spinner sonner`. Hand-built: none (the workspace avatar square is `avatar` with square styling). |

**Layout regions**
- Desktop and tablet, confirm dialog: Dialog centred over a scrim on top of the current screen (board shows Today first run underneath, whose last line reads "Your own notes become a pack in your Personal workspace. Got an invite link from your teacher? Open it on this device to join."). Head: title "Join Bright Path Coaching?" and Close IconButton. Body: workspace Card (inset: avatar square, workspace name, what you join), then the source line (`tiny muted`). Footer: Cancel (ghost) and the primary action.
- "Join with an invite link" dialog (from the workspace menu): head with title and Close; body with one paragraph, then the paste field with its hint; footer Cancel (ghost) and "Open link" (primary).
- Error dialogs (link not valid, expired, used up): head with title and Close; body with one line; footer with one primary Button "Close".
- "Already a member" dialog: title, one line, one primary Button; the board draws no Close IconButton.
- Phone: Sheet from the bottom with grabber, title "Join Bright Path Coaching?" and Close; workspace Card; one primary Button, large and full width ("Join Batch 8B"). No Cancel button (Close and swipe dismiss). The phone board omits the source line; show it under the Card as on desktop (new placement, not on a board).
- There is no code field in any layout.

**Components**: Dialog, Sheet (phone), TextField, Button, IconButton, Card (inset), Spinner, Toast. Screen-specific: workspace avatar square (`ws__avatar--org`).

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Join with an invite link | "Join with an invite link" chosen from the workspace menu (S1.5) | Dialog title "Join with an invite link"; body "Open the invite link your teacher sent, or scan their QR code with this device's camera. It brings you straight here."; field label "Or paste the invite link", placeholder "https://learn.example/join/…", hint "Links come from your teacher or admin." (field `aria-describedby` points to the hint); footer "Cancel", "Open link". |
| Checking | Invite link opened (from outside the app, a QR scan or "Open link") | "Open link" in loading state, label "Checking…" (new, not on a board). A link opened from outside the app shows a Spinner with "Checking the invite link…" (new, not on a board) until the next dialog opens. |
| Confirm | Link matches a valid invite | Dialog title "Join Bright Path Coaching?"; Card: avatar "BR", "**Bright Path Coaching**", "You'll join Batch 8B as a Learner. Your teacher will see your progress in this workspace."; line "From an invite link shared by Riya Kapoor."; footer "Cancel" (ghost), "Join Batch 8B" (primary). |
| Link not valid | Link doesn't match any invite, the invite was turned off, or the pasted text isn't an invite link | Dialog title "That invite link isn't valid"; body (`role="alert"`) "Check you opened the whole link, or ask your teacher to send it again."; Button "Close" (primary). |
| Expired | Invite past its expiry date | Dialog title "This invite link has expired"; body (`role="alert"`) "Ask your teacher for a new link or QR code."; Button "Close". |
| Used up | Invite used its maximum times | Dialog title "This invite link has been used up"; body (`role="alert"`) "Ask your teacher for a new link or QR code."; Button "Close". |
| Joining | "Join Batch 8B" pressed | Primary in loading state; Cancel disabled. |
| Already a member | Valid link for a batch you're in | Dialog title "You're already in Batch 8B"; body "Bright Path Coaching is in your workspace list."; one Button "Open Bright Path Coaching" (primary). |
| Joined | Join succeeded | Dialog closes, the app switches to the joined workspace, Toast (`role="status"`, check icon) "You joined Batch 8B at Bright Path Coaching". |
| Offline | Invite link opened, or "Open link" pressed, with no connection | The "Join with an invite link" dialog shows with the link in the paste field; hint replaced by "Checking an invite link needs the internet. Try again when you're online." (new, not on a board); "Open link" disabled until the connection returns. |

**Copy**
- Workspace menu item: "Join with an invite link" (link icon). Close IconButton "Close".
- Workspace, batch, role and sharer come from the invite: title "Join <workspace>?"; "You'll join <batch> as a <Role>. Your teacher will see your progress in this workspace."; "From an invite link shared by <name>."; primary "Join <batch>".
- Invite links look like `https://learn.example/join/8B-…` (sample domain and token).

**Keyboard**
- "Join with an invite link" dialog: opening moves focus to the paste field; Enter runs "Open link".
- Confirm dialog: focus starts on "Join Batch 8B" (new rule, not on a board); Tab reaches Cancel and Close.
- Error dialogs: focus starts on "Close"; Enter or Escape closes.
- Escape closes any of these dialogs (or the Sheet). Focus returns to the opener, or to `main#stage` when the dialog opened from a link. Back closes it too (query parameter removed).

**Acceptance criteria**
- [ ] No screen has a typed join code field. The only ways in are opening an invite link, scanning its QR code with the device's own camera (which opens the link), or pasting the link into "Or paste the invite link". The app has no QR scanner of its own.
- [ ] The link is checked before joining; "Join <batch>" appears only in the confirm dialog, which names the workspace, batch, role and the person who shared the link.
- [ ] Each invite failure opens its own dialog (not valid, expired, used up) with a "Close" button, never a raw error. A turned-off link shows the "not valid" copy.
- [ ] Pasted text is trimmed; a link with or without `https://` is accepted (new, not on a board). Text that isn't an invite link opens "That invite link isn't valid". "Open link" is disabled while the field is empty (new, not on a board).
- [ ] Opening an invite link while signed out goes to S1.1, keeps the link, and opens the confirm dialog after sign-in.
- [ ] Joining creates the member document with role and batches copied from the invite, then switches to that workspace (`/w/:newWid/` + role home) and shows the Joined Toast.
- [ ] "Open Bright Path Coaching" switches to that workspace without creating anything. Escape on that dialog keeps the current workspace.
- [ ] Cancel or Close on the confirm dialog joins nothing and leaves the person where they were.
- [ ] Offline: "Open link" is disabled with the offline hint; nothing is queued; the link stays in the field.
- [ ] The paste field's `aria-describedby` points to the hint. Each error body has `role="alert"`, so it is announced once when its dialog opens. The confirm dialog is announced by its title and Card text.
- [ ] Every dialog here is a shadcn Dialog (Radix): `role="dialog"`, `aria-modal="true"` and `aria-labelledby` on the title are set by Radix. Focus is trapped and the page behind is hidden from assistive technology while open.
- [ ] Phone (below 600 px): the confirm Sheet is a shadcn Drawer (a Radix modal dialog) named by its heading "Join Bright Path Coaching?", with a visible Close. The paste field is at least 48 px tall with 16 px text. The Sheet's bottom padding includes the safe-area inset so the primary button clears the home indicator.
- [ ] Under `pointer: coarse` the primary, Cancel, Close and the paste field are at least 44 px.
- [ ] 320 px width and 200% zoom: every dialog or Sheet fits with no horizontal page scroll; the Card text and a long pasted link wrap.
- [ ] Forced colours: the field border, the Card edge and the Close icon stay visible.
- [ ] No AI runs here, so no RunBadge.

### S1.5 Workspace switcher

| | |
|---|---|
| Boards | `W1-Workspaces`, `W1-Workspaces-Phone`, `W1-Workspaces-States` |
| Who sees it | Every signed-in person |
| Route | Menu over any `/w/:wid/...` route; choosing a workspace navigates to `/w/:newWid/...` |
| Wave · priority | 1 · Must (from the feature map: Workspaces: personal, group, organisation) |
| Purpose | Show which workspace and role you're in, and switch between Personal, group and organisation workspaces, join one with an invite link, or create one. |
| shadcn/ui | `pnpm dlx shadcn@latest add dropdown-menu drawer avatar skeleton sonner button tooltip`. Hand-built: none (sidebar team-switcher pattern). |

**Layout regions**
- Desktop and tablet: the WorkspaceSwitcher button is the first item of the StatusBar (avatar square, name, role, up-down chevron). Its menu is a Popover anchored below it (board: 92 px from the left, 52 px from the top), medium shadow.
- Phone: the StatusBar shows the avatar and the name only (no role line). Tapping it opens a Sheet titled "Workspaces" with Close, listing the same groups and actions (`role="menu"` named "Workspaces" inside the Sheet).
- Menu order: section "Personal", section "Groups", section "Organisations", divider, "Join with an invite link", "Create a workspace". Empty sections are not shown.

**Components**: WorkspaceSwitcher, Popover, Sheet (phone), Skeleton, Toast, IconButton, Icon.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Closed | Default | Button with avatar, name and role; accessible name "Workspace: Bright Path Coaching, Learner · Batch 8B. Switch workspace". |
| Open | Button pressed | `aria-expanded="true"`; menu (`role="menu"`, name "Workspaces") items are `menuitemradio` with `aria-checked` (no `aria-selected`); the current one has a check icon and hidden text "Current". |
| Switching | A workspace chosen | Button shows the new name first (board: "St Mary's Medical College"); stage shows a Skeleton (title and two text lines); status line "Opening St Mary's Medical College…" (`role="status"`). |
| Offline, not downloaded | Offline, and that workspace has no packs on this device | Its menu item is `aria-disabled="true"`, role line "Learner · Not on this device yet", and under it "Open it once while online to study it offline." |
| Couldn't open | Network or permission error while switching | Toast (`role="alert"`, alert icon) "Couldn't open that workspace. Check your connection and try again."; the app stays on the current workspace. |

**Copy**
- Section headings: "Personal", "Groups", "Organisations".
- Item role lines (sample): "Owner · 1 pack" (Personal), "Teacher" (Maths study group), "Learner · Batch 8B" (Bright Path Coaching).
- Actions: "Join with an invite link" (link icon), "Create a workspace" (plus icon).
- Phone Sheet title: "Workspaces"; Close IconButton "Close".

**Keyboard**
- Enter, Space or Down Arrow on the button opens the menu with focus on the current item; Up/Down move; Home/End jump; Enter selects; Escape closes and returns focus to the button.
- "Join with an invite link" opens the S1.4 "Join with an invite link" dialog (`?join=1`) and focus moves to its paste field.

**Acceptance criteria**
- [ ] Switching keeps the same app when the new role has it (for example Library to Library), else opens the new role's first dock item (new rule, not on a board).
- [ ] Switching changes data only: Dock items present in both roles keep their positions; role-specific apps are added or removed per S1.9.
- [ ] The role is part of every item's accessible name.
- [ ] Offline: workspaces with no downloaded packs are disabled with the "Not on this device yet" line; workspaces with downloaded packs open from cache.
- [ ] Couldn't open: the URL and Dock stay on the previous workspace and the error Toast is announced assertively.
- [ ] "Create a workspace" opens the create flow (not designed on these boards; see review gaps).
- [ ] Desktop and tablet: the menu is a shadcn DropdownMenu (Radix), anchored to the switcher button; clicking outside and Escape close it and return focus to the button.
- [ ] Phone (below 600 px): the Sheet is a shadcn Drawer (a Radix modal dialog, `role="dialog"`, `aria-modal="true"`, labelled by its heading "Workspaces"), with a visible Close; its bottom padding includes the safe-area inset.
- [ ] The menu has no "Join with a code" item and no code field; "Join with an invite link" is the only join action.
- [ ] Under `pointer: coarse` each menu item and Close is at least 44 px tall.
- [ ] 320 px width and 200% zoom: the menu fits the viewport with 16 px gutters, names wrap instead of being cut off, no horizontal page scroll.
- [ ] Forced colours: the current item keeps a visible outline and its check icon.
- [ ] Reduced motion: the Popover and Sheet appear without slide or fade.

### S1.6 Today, first run

| | |
|---|---|
| Boards | `W1-TodayEmpty`, `W1-TodayEmpty-Tablet`, `W1-TodayEmpty-Phone` |
| Who sees it | Learners (any workspace) with no plan yet: no assigned packs and no packs of their own |
| Route | `/w/:wid/today` |
| Wave · priority | 1 · Must (from the feature map: Device readiness and model download; Adaptive daily plan) |
| Purpose | Make the first open useful: start the on-device model download (desktop and tablet), say plainly that tutoring uses the cloud (phone), and offer a first pack (the sample chapter, own notes, or an invite link from a teacher). |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button tooltip badge kbd dropdown-menu popover drawer sonner card progress empty spinner`. Hand-built: StatusBar, phone bottom-bar Dock (from S1.9), ModelStatus (composed from `card`, `progress`, `badge`). |

**Layout regions**
- Desktop: full shell (learner Dock, Today current; StatusBar with ModelStatus chip "Set up offline tutoring"). Stage, capped at 960 px and left-aligned: page head ("Today" and the date), ModelStatus card, EmptyState.
- Tablet portrait (834 × 1112): rail Dock; the StatusBar command trigger narrows to a 220 px basis; same stage order.
- Phone (390 × 844): phone StatusBar (workspace name, search button, account), stage in one column, bottom bar Dock (Today, Library, Snap, Progress, More). Phones use the phone web app and run no on-device model, so the stage shows the phone cloud card ("Tutoring on this phone uses the cloud", cloud icon, no buttons) in place of the ModelStatus card; there is no model chip and no download on phone.
- One primary action per screen: on desktop and tablet, while the ModelStatus card shows, "Get this device ready" is the only primary button; the EmptyState buttons are secondary and ghost. The phone card has no button.

**Components**: StatusBar, Dock, ModelStatus (card and chip), EmptyState, Button, Link, Icon. The EmptyState text has no highlight mark (the highlight is reserved for the learner's own highlights).

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Not set up | First run, model available, not downloaded | ModelStatus card (`section` labelled by its `h2`) heading "Set up offline tutoring", text "Download the on-device model once. It's a few gigabytes and can take a while. After that, hints, explanations and grading work without internet. You can keep using the app while it downloads.", Buttons "Get this device ready" (primary), "Not now" (ghost). |
| Other device states | `kernel.status().device` | The card shows the matching S1.8 state with the same copy (Checking, Downloading, Paused, Ready once, Cloud only, Not enough space, Download stopped). |
| Not now | "Not now" pressed | Card is removed from Today; the chip stays "Set up offline tutoring" and still opens S1.8. |
| Phone | Opened on a phone (phone web app) | Card (`section` labelled by its `h2`, cloud icon) heading "Tutoring on this phone uses the cloud", text "Hints, explanations and grading need a connection here. Reading, cards and multiple-choice practice work offline once a pack is downloaded." No buttons. |
| No plan yet | No packs | EmptyState (planner icon) heading "No study plan yet", text and actions as in Copy. |
| Plan exists | First pack assigned or built | This screen is replaced by the full Today (Wave 3 spec). |

**Copy**
- Page head: "Today"; sub is the date, format "Thursday, 20 November" (weekday, day, month).
- EmptyState heading "No study plan yet"; text "Your plan is built from your packs and what you've already mastered. It appears when your teacher assigns a pack or when you add your own notes."
- Buttons, in this order: "Open the sample chapter" (secondary, pack icon), "Add your own notes" (ghost, plus icon).
- Line under the buttons (plain text, no link): "Your own notes become a pack in your Personal workspace. Got an invite link from your teacher? Open it on this device to join."

**Keyboard**
- Tab order: skip link ("Skip to content"), StatusBar, Dock, "Get this device ready", "Not now", "Open the sample chapter", "Add your own notes". Phone: the cloud card has no Tab stop, so Tab goes from the StatusBar to "Open the sample chapter".
- After "Get this device ready", focus stays on the card, whose heading changes to the Downloading state.

**Acceptance criteria**
- [ ] "Get this device ready" starts the model download (`initializeDeviceModel`) and the card and chip switch to Downloading; the person can navigate away and the download continues.
- [ ] "Not now" hides the card on Today for this device; the chip remains and opens `/settings/device`.
- [ ] The Ready card shows once on Today after a finished download, then only the chip (S1.8).
- [ ] "Add your own notes" opens S2.1 in the person's Personal workspace (switching workspace if the person is in a group or organisation workspace); "Open the sample chapter" opens the sample pack. The invite line is plain text with no link or code field.
- [ ] Phone: the phone cloud card shows instead of the ModelStatus card; there is no "Get this device ready", no download and no model chip. Its heading is an `h2` under the page `h1` "Today". The phone card is chosen by device (a phone), not by window width alone, so a narrow desktop window keeps the ModelStatus card (new rule, not on a board).
- [ ] Desktop and tablet: while the ModelStatus card shows, the screen has exactly one primary button ("Get this device ready"); "Open the sample chapter" is secondary and "Add your own notes" is ghost.
- [ ] The ModelStatus card heading is an `h2` under the page `h1` "Today"; the EmptyState heading "No study plan yet" is also an `h2`.
- [ ] No AI result appears in the first-run state, so no RunBadge.
- [ ] Offline: the page renders from cache; "Get this device ready" is disabled with the hint "Downloading needs the internet." (new, not on a board); the EmptyState actions that need nothing online still work.
- [ ] No local model and cloud-only device: the card shows "This device will use cloud tutoring" (S1.8) instead of the set-up card.
- [ ] ModelStatus progress changes are announced at 25% steps and on finish through the shell's `#sr-status` live region.
- [ ] Under `pointer: coarse` all buttons are at least 44 px tall.
- [ ] The card and EmptyState respond to the stage width (container query): below 560 px of stage width their buttons stack and wrap their labels.
- [ ] 320 px width and 200% zoom: the card and EmptyState reflow with no horizontal page scroll.
- [ ] Phone: the bottom Dock and the StatusBar respect the safe-area insets (S1.9).
- [ ] Forced colours: the card edge, the button outlines and the progress bar stay visible.

### S1.7 Command palette

| | |
|---|---|
| Boards | `W1-Palette`, `W1-Palette-Phone`, `W1-Palette-States` |
| Who sees it | Every signed-in person, on every shell screen |
| Route | Overlay over the current route, query `?palette=1` (new, not in the route table) |
| Wave · priority | 1 · Should (from the feature map: Command palette and voice commands) |
| Purpose | Go to any app, pack or concept, or do something, by typing or speaking. Free text that matches nothing is understood on the device and shown as the action it will run, with where it will run, before anything happens. |
| shadcn/ui | `pnpm dlx shadcn@latest add command dialog button tooltip kbd spinner`. Hand-built: RunHint, voice input (mic toggle and level meter), Confirm row, status line. |

**Layout regions**
- Desktop and tablet: modal palette over a scrim, aligned to the top with 96 px above it, large shadow. Rows: search row (search icon, input, mic IconButton), results listbox grouped under overline headings, footer with key hints.
- Phone: full-screen page: search row 56 px tall with a back-arrow IconButton "Close", the input, and the mic IconButton; the list fills the rest. No footer. Phones run no on-device model, so AI rows carry RunHint "Uses the cloud" (board: "Quiz me on Linear equations").
- Rows show where an action will run with a RunHint (glyph and words, not a button) at the row's end. RunBadge is never shown in the palette: RunBadge is only for results, RunHint is the pattern before an action runs.

**Components**: CommandPalette, RunHint, IconButton, Icon. Kernel task: intent classification (`kernel.run`, light interactive task).

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Open, empty query | Ctrl/Cmd+K, the StatusBar trigger, or the phone search button | Groups "Do": "Start today's plan" (selected, hint `Enter`), "Quiz me on Linear equations" (RunHint "Runs on this device"), "Review 12 due cards", "Snap a question"; "Go to": "Today" (hint "App"), "Library" ("App"), "Algebra 1 · Chapter 4: Linear equations" ("Pack"); "Recent": "Learn: Solving two-step equations" ("Yesterday"). |
| Typing, matches | Text matches apps, packs, concepts (query "two-step") | "Go to": "Concept: Solving two-step equations" (hint "Linear equations", selected), "Practice: Two-step equations" ("10 questions"); "Do": "Quiz me on Two-step equations" (RunHint "Runs on this device"). |
| Understanding | Free text with no match, while classifying on the device | One row: spinner and "Working out what you mean…" (muted). |
| No match, understood | Classifier returns an action | Group "Ask": "Reschedule tomorrow's plan to 20 minutes" with RunHint "Uses the cloud" and `Enter`, selected; note row "Understood on this device. Nothing changes until you press Enter." |
| Confirm a change | The chosen action changes data | Group "Confirm": "Move 12 due cards to Friday?" (hint "`Enter` to confirm", selected), "Cancel" (hint `Esc`, x icon). |
| Couldn't understand | Classifier returns no action | One row, info icon: "We couldn't work that out. Try a short phrase, like “quiz me on fractions”." |
| Needs the cloud, offline | Matched action is cloud-only and the device is offline | Group "Do": "Research: causes of low stroke volume" with RunHint "Uses the cloud", selected; note row "You're offline. This will run when you're back online." Pressing Enter queues it (S1.10). |
| Listening | Mic pressed, or Ctrl+Space held | Mic IconButton `aria-pressed="true"`; live words appear in the input (CommandPalette card: mic filled, level meter). |
| Understood in the cloud | Local model not ready, online (Kernel rule 6) | As "No match, understood", with note "Understood in the cloud. Nothing changes until you press Enter." (new, not on a board). Device-run rows such as "Quiz me on…" show RunHint "Uses the cloud" instead of "Runs on this device". |
| Can't understand offline | Offline and no local model (Kernel rule 4 would queue) | Only matches are shown; the free-text row reads "Free text needs the internet on this device. Try an app or pack name." (new, not on a board). |

**Copy**
- Input placeholder and label: "Go to, or do something…" (accessible name "Go to, or do something").
- Mic IconButton: "Speak a command (hold Ctrl Space)" (desktop), "Speak a command" (phone).
- Footer: "↑ ↓ to move", "Enter to run", "Esc to close", "Hold Ctrl+Space to speak".
- StatusBar trigger: "Go to, or do something…" with key "Ctrl K"; accessible name "Go to, or do something. Shortcut Ctrl K". Phone search IconButton accessible name: "Go to, or do something".
- RunHint labels: "Runs on this device", "Uses the cloud".

**Keyboard**
- Ctrl+K (Cmd+K on macOS, shown as "⌘ K" (new, not on a board)) opens it from anywhere in the shell; focus goes to the input.
- Up/Down move the selection (`aria-activedescendant`), Enter runs the selected row, Escape closes and returns focus to where it was.
- Hold Ctrl+Space to speak (push to talk); the mic button also toggles on click. Typing is always available as the alternative to voice.
- In a Confirm row, Enter confirms and Escape cancels the action only (the palette stays open).
- Letters typed while the palette is open go to the input only; the palette defines no single-key shortcuts.

**Acceptance criteria**
- [ ] Matches render before any AI call; classification starts only when there are no matches, after typing pauses (debounce).
- [ ] Every AI-derived row (Ask, Do with an AI action) shows a RunHint for the Kernel route it will use: "Runs on this device" when the local model is ready (rule 5), "Uses the cloud" when it isn't or the action is cloud-only (rules 1 and 6). No row shows a RunBadge; the RunHint is not focusable and not a button.
- [ ] Nothing that changes data runs from free text without the Confirm row and an explicit Enter.
- [ ] Offline, a cloud-only action run with Enter is queued: it appears in the Waiting tasks list (S1.10) with the row's title, and its result later carries RunBadge "Cloud" (while waiting, "Will run when online").
- [ ] Allowance reached (Kernel rule 7): cloud-only rows show the README copy "Your workspace has used this month's cloud allowance. On-device tutoring still works." as the note row and do not run.
- [ ] The "Understanding" row appears within 0.4 s of the pause. The on-device answer targets 3 s on a capable device with the model warm, so the row stays until the result arrives.
- [ ] Phone: every AI row shows RunHint "Uses the cloud", never "Runs on this device"; free text is understood in the cloud ("Understood in the cloud" state), and offline the "Can't understand offline" row shows. Queued results carry "Will run when online".
- [ ] The input is a combobox with `aria-activedescendant` pointing to the selected option (each option has an id); the selected option's accessible name includes its hint and RunHint label; results are announced politely as "N results" (new, not on a board), not per keystroke.
- [ ] Status rows ("Working out what you mean…", "We couldn't work that out…", the note rows) are not options: they sit in a `role="status"` line outside the listbox, so arrow keys never land on them.
- [ ] Voice has a typed alternative (the input itself) and nothing runs by voice without Enter.
- [ ] The palette is a shadcn CommandDialog (Radix Dialog) on desktop, tablet and phone, named "Command palette"; `role="dialog"` and `aria-modal="true"` are set by Radix. Focus starts in the input, the page behind is hidden from assistive technology, focus returns to the opener on close, and Back closes it.
- [ ] Phone: full-screen layout, Close is a visible button; the search row clears the top safe-area inset.
- [ ] Under `pointer: coarse` every row, the mic and Close are at least 44 px tall.
- [ ] 320 px width and 200% zoom: long row titles wrap, the RunHint moves under the title, no horizontal page scroll.
- [ ] Forced colours: the selected option keeps a visible outline (not only a fill), and the RunHint glyph and text stay visible.
- [ ] Reduced motion: no scale or fade on open.

**Actions from words (built in MD-296)**

Free text that matches no row is sent to the Kernel's `classify` task, which answers with one action word (it is capped at 16 tokens on the device). The model only decides *what* is wanted; *which* pack or concept is meant is found by code from the packs on this device, so the model never sees study data and can only point at something the learner has. If the words name nothing the learner has, the action falls back to the pack in use.

| Word | Row shown (example) | Where it goes | Asks first |
|---|---|---|---|
| quiz | "Quiz me on Solving two-step equations" | Practice for that concept, or the pack | No |
| learn | "Learn: Variables on both sides" | Learn | No |
| weak | "Open my weak concepts (3)" | Progress | No |
| cards | "Review 12 due cards" | Cards | No |
| map | "Open the concept map of Linear equations" | Map (S5.5) | No |
| test | "Start a practice test on Linear equations" | Practice for the pack; a learner with tests from a teacher goes to Today | Yes: "Start a practice test on X? Your answers count toward your progress." |
| simpler | "Explain this passage simpler" | Learn with `?explain=simpler`: runs one "simpler" explanation on the selected words, once | No (the explanation is a result, with its own RunBadge) |
| continue | "Continue Linear equations" | Learn at the concept in use | No |

Understood but nothing to do ("Nothing is weak right now…", "No cards are due. You're up to date.", "You don't have a pack yet. Add your own notes first.") shows as a status line, never as a row. Plain navigation matches (apps, packs) still show at once with no AI.

### S1.8 Device readiness

| | |
|---|---|
| Boards | `W1-Device`, `W1-Device-States`; the same ModelStatus card on S1.6 Today first run; onboarding device step `W3-Onboard-Device` |
| Who sees it | Every signed-in person, for the device they are on |
| Route | `/settings/device`; onboarding step `/w/:wid/onboarding/device`; card on `/w/:wid/today` (S1.6) |
| Wave · priority | 1 · Must (from the feature map: Device readiness and model download) |
| Purpose | Say whether this device can tutor offline, download the on-device model once (several gigabytes) without blocking study, and show what is stored here and where AI runs. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button tooltip badge kbd dropdown-menu popover drawer sonner breadcrumb card progress item spinner`. Hand-built: StatusBar and phone Dock (from S1.9), ModelStatus (composed from `card`, `progress`, `badge`), progress ring in the chip (SVG), trace definition list. |

**Layout regions**
- Desktop `/settings/device`: full shell (Dock: Settings current; ModelStatus chip "Getting ready · 42%"). Stage: Breadcrumb "Settings › This device", page head, ModelStatus card (full width), then a 2-column grid: "Stored on this device" Card and "Where AI runs" Card.
- Tablet and narrow windows: same; the grid becomes one column below 560 px of stage width (container query on the stage) (no tablet board).
- Phone: one column; StatusBar has no model chip (no phone board). Phones use the phone web app and run no on-device model, so the page shows the S1.6 phone card "Tutoring on this phone uses the cloud" in place of the ModelStatus card, with no download (new placement, not on a board).
- Onboarding device step (`W3-Onboard-Device`, specified with onboarding in S3.2): focus layout (no Dock), content 680 px centred: overline "Step 1 of 4" over a Progress bar at 25% (`role="progressbar"`, name "Setup progress"); h1 "Get this device ready"; sub "Hints, explanations and grading can run on this device, so they keep working offline. It's a one-time download of a few gigabytes."; a ModelStatus card, heading "This device can tutor offline", text "You can keep going while it downloads. The cloud answers until it finishes."; then a row with "Not now" (ghost) and "Get this device ready" (primary, large, arrow-right icon), the same labels as the S1.8 card.

**Components**: ModelStatus (card and chip), Progress, Breadcrumb, Card, List, Button, RunBadge, Icon. Screen-specific: trace definition list (`dl.trace`).

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Checking | On first open of each session | Spinner; heading "Checking this device…"; text "Seeing whether it can run the on-device model." Chip: spinner + "Checking this device…". |
| Not set up | Model available, not downloaded | Heading "Set up offline tutoring"; text "Download the on-device model once. It's a few gigabytes and can take a while. After that, hints, explanations and grading work without internet. You can keep using the app while it downloads."; Buttons "Get this device ready" (primary), "Not now" (ghost). Chip: download icon + "Set up offline tutoring". |
| Downloading | After "Get this device ready" | Download icon; heading "Getting this device ready for offline tutoring"; text "You can keep studying. The cloud answers until this finishes."; Progress (`role="progressbar"`, label "Model download"); meta left "42% downloaded", right "Keep this tab open, or install the app". Chip: ring + "Getting ready · 42%". |
| Paused | Connection lost mid-download | Clock icon; heading "Download paused"; text "You're offline. The download continues when you're back online."; Progress in queued tone; meta "63% downloaded". Chip: alert icon + "Download paused". |
| Ready | Download finished (shown once on Today, then only the chip) | Device icon; heading "Offline tutoring is ready"; text "Hints, explanations and grading now run on this device, online or off. On-device answers are in English. Other languages use the cloud." Chip: device icon + "Offline tutoring ready". |
| Cloud only | Browser or hardware can't run the model | Cloud icon; heading "This device will use cloud tutoring"; text "Everything works while you're online. Offline tutoring needs Chrome on a capable desktop or laptop." Chip: cloud icon + "Cloud tutoring". |
| Not enough space | Storage quota too small | Alert icon; heading "Not enough storage space"; text "The on-device model needs a few gigabytes free. Free up space, then try again. Cloud tutoring works meanwhile."; Button "Try again" (small, refresh icon). Chip: as Paused tone with "Not enough space" (new, not on a board). |
| Download stopped | Any other failure | Alert icon; heading "The download stopped"; text "Something interrupted it. Try again; it continues from where it stopped. Cloud tutoring works meanwhile."; Button "Try again" (small, refresh icon). Chip: "Download stopped" (new, not on a board). |

**Copy**
- Breadcrumb: "Settings", "This device".
- Head "This device"; sub "What runs here, what's stored here, and what waits for a connection."
- "Stored on this device" Card: rows "Linear equations" / "Version 2 · available offline" and "Audio lessons" / "2 lessons · available offline", each with Button "Remove" (small, ghost).
- "Where AI runs" Card: "Short tasks like hints, explanations and grading run on this device when it's ready. Longer tasks, web research and audio use the cloud. Every result shows where it ran."; rows "Now": RunBadge "Cloud" + "until the download finishes"; "On-device languages": "English (other languages use the cloud)".
- "Now" row in other states (new, not on a board): Ready: RunBadge "On this device" + "for short tasks"; Cloud only, Not set up, Not enough space, Download stopped: RunBadge "Cloud" + "for every task". Phone: RunBadge "Cloud" + "for every task" online, RunBadge "Will run when online" offline.
- Chip accessible name: "<chip label>. Device settings".

**Keyboard**
- Tab order on `/settings/device`: Breadcrumb link, card action(s), each "Remove", RunBadge in "Where AI runs".
- The chip in the StatusBar is a button; Enter opens `/settings/device` and focus lands on the page heading.

**Acceptance criteria**
- [ ] The card and chip state come only from `kernel.status().device` plus download progress; both always agree.
- [ ] Phone: no ModelStatus states, no download and no "On this device" RunBadge; the phone cloud card shows and the "Now" row reads "Cloud" online or "Will run when online" offline. No copy mentions an Android app or on-device tutoring on phones.
- [ ] Ready card and "Where AI runs" name English as the only on-device language; a result in another language runs in the cloud with the reason "On-device answers are in English, so the cloud answered this one."
- [ ] The download never blocks the app: every other route stays usable while Downloading, Paused or Checking.
- [ ] During Downloading, AI results carry the RunBadge "Cloud" (Kernel rule 6) until Ready; after Ready, light interactive tasks carry "On this device" (rule 5).
- [ ] Offline during download shows Paused; reconnecting resumes from the stopped point without user action.
- [ ] "Try again" restarts the download from where it stopped.
- [ ] "Remove" frees that pack's stored chunks and the row's meta changes to "Not on this device" (new, not on a board); removing never deletes progress.
- [ ] Progress is announced at 25% steps and on finish through the shared polite live region, not on every percent.
- [ ] The Ready card renders once on Today; on later visits only the chip shows it.
- [ ] Workspace policy `device-only` with no local model (Kernel rule 2): the card shows "Your workspace keeps AI on the device. Set up offline tutoring to use hints, explanations and grading." (new, not on a board).
- [ ] Onboarding device step: "Get this device ready" starts the download and moves to the next step; "Not now" moves on without downloading; both are enabled in every state, including while downloading. The step's Progress bar has `role="progressbar"`, a value of 25 and the name "Setup progress".
- [ ] Every ModelStatus card heading is an `h2` (under the page `h1` "This device", or under the h1 of the screen that hosts the card), and the card is a `section` labelled by it.
- [ ] Under `pointer: coarse` buttons, "Remove" and the RunBadge have targets at least 44 px (the RunBadge keeps its small visual and gets a larger hit area).
- [ ] The grid reflows by stage width (one column below 560 px of stage width); 320 px width and 200% zoom keep the meta line wrapping, not clipping, with no horizontal page scroll.
- [ ] Forced colours: the progress bar fill uses the system highlight colour and the chip keeps a visible border, so progress and state stay visible.
- [ ] Reduced motion: the spinner and the progress fill animate without easing; the ring updates in steps.

### S1.9 App shell and navigation by role

| | |
|---|---|
| Boards | `W1-Navigation`, plus the Dock and StatusBar on every board (Dock, StatusBar, sync chip, ModelStatus chip, QueueIndicator, account button, skip link to the stage, `#sr-status` live region); waiting tasks in `W1-Queue` (S1.10) |
| Who sees it | Every signed-in person, on every `/w/:wid/...` and `/settings/...` route except focus layouts (tests, onboarding) |
| Route | All app routes |
| Wave · priority | 1 · Must (from the feature map: Workspaces: personal, group, organisation; Cross-device sync of packs and progress; Offline job queue; Inference scheduler and traces) |
| Purpose | One shell for every role: a Dock of apps that roles add to but never reorder, and a StatusBar that always shows workspace, sync, the on-device model, waiting tasks and the account. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button tooltip badge kbd dropdown-menu popover drawer sheet sonner command item separator avatar spinner`. Hand-built: StatusBar (header with sync, queue and model chips), phone bottom-bar Dock, skip link, `#sr-status` live region, progress ring in the model chip (SVG). |

**Layout regions**
- Desktop: CSS grid `app` with StatusBar across the top, Dock as a left rail, Stage (`main#stage`) in the middle, optional side Panel on the right (`app--panel`).
- Every shell starts with two elements before the StatusBar: the skip link "Skip to content" (hidden until focused, then shown at the top left) and an empty visually hidden `div#sr-status` with `role="status"` and `aria-live="polite"`, the one shared live region for sync, model and queue changes.
- The Stage is a size container (`container: stage / inline-size`). Screen layouts respond to the stage width, not the viewport: 4- and 3-column grids drop to 2 columns below 880 px of stage width, two-part splits stack below 880 px, and every grid is one column below 560 px.
- Tablet: same rail Dock; a side Panel opens over the Stage instead of beside it.
- Phone (`app--phone`, and any window below 600 px wide): StatusBar on top, Stage, Dock as a bottom bar with four apps and More. Side Panels become Sheets. The StatusBar's top padding includes the top safe-area inset; the bottom Dock's bottom and side padding include the bottom, left and right safe-area insets.
- Focus layout (`app--focus`): StatusBar only, no Dock.
- Desktop Dock, top to bottom: product mark (a link named "Home"), role apps, spacer, "Settings" at the bottom.
  - Learner: Today, Library, Snap & Solve, Notes, Planner, Progress.
  - Teacher: Home, Library, Pack Builder, Batches, Assignments, Tests, Insights.
  - Owner and Admin: the teacher set, a separator, then the admin apps (Members, Usage, Policy, Plan). Each person has one role, and Owners and Admins can do everything a Teacher can, so there is no admin-only Dock. This dense Dock hides its labels in windows 860 px tall or less (600 px wide or more); names stay as accessible text and tooltips, items stay 44 px tall.
  - Personal workspace: the learner set; Library offers "Add sources".
- Phone bar: Learner: Today, Library, Snap, Progress, More. Teacher: Home, Library, Batches, Insights, More. Owner and Admin: Home, Insights, Usage, Members, More. There is no admin-only phone bar.
- Phone More Sheet (learner, drawn): "Notes", "Planner", "Settings". Other roles: the role's remaining apps in Dock order, then "Settings" (new, not on a board).
- Desktop StatusBar, left to right: WorkspaceSwitcher, command trigger, spacer, sync chip, QueueIndicator chip (only when above 0), ModelStatus chip, account button (avatar).
- Phone StatusBar: WorkspaceSwitcher (name only), spacer, status chip (only when not normal, for example offline), search IconButton, account button.

**Components**: Dock, StatusBar, WorkspaceSwitcher, CommandPalette (trigger), ModelStatus (chip), QueueIndicator, Popover, Sheet, Toast, TraceDrawer, Icon.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Synced | All local events flushed | Sync chip: synced icon + "Synced". |
| Syncing | Flush in progress | Sync chip: sync icon + "Syncing…". |
| Offline | No connection | Sync chip in a neutral tone (never red): offline icon + "Offline". Announced once: "You're offline. On-device tutoring still works." On a phone, which has no on-device tutoring, the announcement is "You're offline. Reading, cards and multiple-choice practice still work." (new, not on a board). Phone: status chip with offline icon and the text "Offline", or "2 waiting" when tasks wait; accessible name "Offline. Status details" or "Offline, 2 waiting. Status details". |
| Sync needs attention | Sync failed repeatedly | Sync chip: alert icon + "Sync needs attention". |
| Offline popover | Offline chip pressed | Popover title "You're offline", text "On-device tutoring still works. Your progress is saved on this device and syncs when you're back online.", actions "Try to reconnect" (refresh icon), "See 2 waiting tasks" (clock icon, only when tasks wait; opens S1.10). |
| Queue chip | Cloud tasks queued, running or parked | QueueIndicator chip, with full behaviour in S1.10: "2 waiting" (amber, clock), "Running 1 of 2" (blue, spinner), "1 needs attention" (red, alert; "2 need attention" for more than one). Hidden when the count is 0. |
| Model chip | `kernel.status().device` | Chip states as in S1.8: "Checking this device…", "Set up offline tutoring", "Getting ready · 42%", "Offline tutoring ready", "Cloud tutoring", "Download paused". |
| Account menu | Account button pressed | Popover with the person's name and email, "Settings", "Sign out"; for guests "Create account" instead of the email (new, not on a board). |
| Dock badge | Count to show (for example due cards) | Red count pill on the item; the count is part of the item's name ("Cards, 12 due"). |

**Copy**
- Dock labels as listed above; Dock `nav` accessible name "Apps"; product mark: a link named "Home" (desktop Dock) that opens the role's first Dock item; on sign-in it is an image named "Learning OS".
- Command trigger: "Go to, or do something…", key "Ctrl K"; accessible name "Go to, or do something. Shortcut Ctrl K".
- Phone search IconButton accessible name: "Go to, or do something".
- Account button accessible name: "Account and settings" (desktop and phone).
- Sync chip accessible name: "<label>. Sync details". Queue chip: "<label>. Show queue". Model chip: "<label>. Device settings". Phone status chip: "Offline. Status details" / "Offline, <n> waiting. Status details".
- More Sheet title "More", Close "Close".
- Skip link: "Skip to content", first focusable element on every shell page, visible on focus, targets `#stage`.

**Keyboard**
- Tab order: skip link, StatusBar (workspace, command trigger, sync, queue, model, account), Dock items top to bottom (product mark first), Stage, side Panel.
- Ctrl/Cmd+K opens the palette from anywhere (S1.7).
- Chips open their Popovers; Escape closes a Popover and returns focus to its chip.
- F6 (or the Toast region shortcut) moves focus to the Toast region (Toast card).
- Dock items are links with `aria-current="page"` on the current app.
- Single-key shortcuts (a letter, digit or Space on its own) are never global: each one works only while its component has focus (for example a card, a canvas or a radio group), so typing or dictating elsewhere never triggers them. Global shortcuts always use a modifier (Ctrl/Cmd+K, Ctrl+Space) or F6.

**Acceptance criteria**
- [ ] The Dock renders exactly the role's apps in the listed order; switching workspace never reorders items present in both roles.
- [ ] Owner and Admin see the teacher set, a `role="separator"`, then the admin set; no role renders the admin apps alone, on desktop or phone; in windows 860 px tall or less the dense Dock shows icons only, with each name still exposed as text and as a tooltip.
- [ ] The product mark in the desktop Dock is an `<a>` named "Home" (not an image) that opens the role's first Dock item.
- [ ] Below 600 px the Dock is a bottom bar of four apps and More; More opens a Sheet with the remaining apps and Settings.
- [ ] The skip link "Skip to content" is the first Tab stop on every shell page, is visible when focused, and moves focus to `main#stage`.
- [ ] Every shell contains exactly one `#sr-status` element (`role="status"`, `aria-live="polite"`, visually hidden), present and empty at load. Sync, model and queue changes are announced through it; offline is announced once per change, never as an error.
- [ ] The QueueIndicator renders only when the queue count is above 0 and its count is in its accessible name (S1.10).
- [ ] The sync details and the queue list are shadcn Popovers (Radix) and the account menu is a shadcn DropdownMenu (Radix), each anchored to its chip or button; they close on Escape and on a click outside, and focus returns to the control that opened them. Menus follow the menu pattern; other content is non-modal.
- [ ] Every Sheet (More, Workspaces, Join, Waiting tasks, phone Panels) is a modal dialog named by its heading, with a visible Close: a shadcn Drawer or Sheet (Radix Dialog) with `role="dialog"`, `aria-modal="true"` and `aria-labelledby` on the heading, as the boards draw it.
- [ ] Every AI result anywhere in the shell carries a RunBadge; pressing it opens the TraceDrawer (Panel on desktop, Sheet on phone) and Escape returns focus to the badge. Controls that will start an AI task carry a RunHint instead ("Uses the cloud" or "Runs on this device"), never a RunBadge.
- [ ] The StatusBar `header` and Dock `nav` are landmarks; the Stage is the only `main`.
- [ ] Emulated offline: the app shell loads from the service worker; the sync chip shows "Offline"; cloud tasks join the queue (S1.10) with RunBadge "Will run when online".
- [ ] Phone (phone web app): no result carries RunBadge "On this device". AI results show "Cloud" online and "Will run when online" offline, and controls that start AI show RunHint "Uses the cloud".
- [ ] Single-key shortcuts fire only while their component has focus; pressing a letter with focus in the StatusBar, the Dock or a text field triggers nothing.
- [ ] Under `pointer: coarse` (any touch screen, not only phone widths) Dock items, chips, IconButtons, buttons, tabs and menu items are at least 44 px; RunBadges and citations keep their small visual and get a 44 px hit area. Fine pointers: targets at least 24 px.
- [ ] Phone: on a device with a notch and a home indicator, the StatusBar content sits below the top safe-area inset and the Dock items sit above the bottom inset (check in a simulator with `viewport-fit=cover`).
- [ ] Layouts reflow at 880 px and 560 px of stage width (container queries on the stage), including when a side Panel narrows the stage on desktop.
- [ ] 320 px width and 400% zoom (desktop window at 1280 px): the phone grid applies below 600 CSS px, StatusBar items do not overlap, button and list labels wrap rather than being cut off, and there is no horizontal page scroll.
- [ ] Forced colours (Windows high contrast): the current Dock item and current route tab keep a visible outline; RunBadge, model chip, queue chip and tags keep a visible border; progress fills use the system highlight colour.
- [ ] Reduced motion: Popovers, Sheets and page changes have no movement.

### S1.10 Waiting tasks

| | |
|---|---|
| Boards | `W1-Queue` (desktop popover from the queue chip, phone sheet from the offline chip, chip states for back online and after 5 failed tries, the done Toast); the running and failed rows are from the QueueIndicator component card |
| Who sees it | Anyone with cloud tasks waiting on this device: learners (worked solutions, cloud checks, research) and teachers (builds, regenerations) |
| Route | Popover over the current route on desktop and tablet (no route change); Sheet on phone, query `?queue=1` (new, not in the route table) so Back closes it |
| Wave · priority | 1 · Must (from the feature map: Offline job queue) |
| Purpose | Show every cloud task that is waiting for a connection, running or stuck, in the order it will run, say what each one will give and where it came from, and let the person cancel or retry it. Nothing waits silently. |
| shadcn/ui | `pnpm dlx shadcn@latest add badge popover drawer item button tooltip sonner spinner`. Hand-built: none (QueueIndicator is composed from `badge`, `popover` or `drawer`, and `item`). |

**Layout regions**
- Desktop and tablet: the QueueIndicator chip sits in the StatusBar between the sync chip and the ModelStatus chip. Pressing it opens a Popover (380 px wide) anchored below the chip: heading, one intro line, then one row per task (clock icon, title, meta line, "Cancel" ghost button on the right).
- Phone: there is no queue chip; the status chip in the StatusBar shows "2 waiting". Pressing it opens a Sheet from the bottom: grabber, heading and Close, intro line, the same rows. The Dock stays visible under the scrim.
- Other entry points: "See 2 waiting tasks" in the offline sync popover (S1.9), and any "Will run when online" line or RunBadge on a queued result.
- Rows are in run order, first in first out.

**Components**: QueueIndicator, Popover, Sheet, Button, IconButton, Toast, Icon, StatusBar.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Hidden | Queue empty | No queue chip on desktop; the phone status chip reads "Offline" when offline and is absent when online. |
| Waiting | Cloud tasks queued while offline | Desktop chip (amber, clock) "2 waiting", accessible name "2 waiting. Show queue". Phone status chip "2 waiting", accessible name "Offline, 2 waiting. Status details". Popover heading "2 tasks waiting", text "You're offline. These run in the cloud when you're back online, in this order." Phone Sheet heading "2 tasks waiting", text "They run in the cloud when you're back online." Rows: "Worked solution: 3(x − 2) + 4 = 19" / "Snap & Solve · added 4:12 pm · runs when you're back online" + "Cancel"; "Cloud check of your answer to Q5" / "Practice · Cardiac output · added 4:20 pm" + "Cancel". |
| One task | Exactly one task queued | Chip "1 waiting"; heading "1 task waiting" (new, not on a board). |
| Cancelled | "Cancel" pressed on a row | The row is removed and the count drops; `#sr-status` announces "Cancelled: <task title>" (new, not on a board). At 0 the Popover or Sheet closes and the chip disappears. |
| Running | Back online, draining | Chip (blue, spinner) "Running 1 of 2", accessible name "Running 1 of 2. Show queue". The running row shows a sync icon and no Cancel (QueueIndicator card); its meta reads "Running now" (new, not on a board). |
| Busy, retrying | 429 or 503 from the cloud | Running row meta "Busy right now. We'll retry in a moment." (QueueIndicator card). The chip stays "Running 1 of 2". |
| Needs attention | A task failed 5 tries and is parked | Chip (red, alert) "1 needs attention", accessible name "1 needs attention. Show queue"; with more than one, "2 need attention". Row (QueueIndicator card): alert icon, title (for example "Research: causes of low stroke volume"), meta "Didn't finish after 5 tries.", Button "Retry" (small). A "Cancel" ghost button beside Retry (new, not on a board). |
| Allowance reached | Workspace cloud allowance used up while tasks wait (Kernel rule 7) | Rows stay in the list and don't run; meta "Your workspace has used this month's cloud allowance." (README copy, new placement, not on a board). The chip stays "<n> waiting". |
| Done | A queued task finishes | The row disappears; Toast (`role="status"`, check icon) "Worked solution is ready" with "Open" (ghost, small). The chip disappears when the count reaches 0. |

**Copy**
- Chip labels: "<n> waiting", "Running <i> of <n>", "1 needs attention" / "<n> need attention".
- Heading: "<n> tasks waiting" ("1 task waiting" for one).
- Row titles name what the task gives the person ("Worked solution: …", "Cloud check of your answer to …", "Research: …"), never a job ID. Row meta: "<source app> · added <time>", plus "· runs when you're back online" on the first row while offline.
- Toast: "<Result> is ready" with "Open" (board: "Worked solution is ready").
- Cancel accessible name: "Cancel <task title>" (new, not on a board), so repeated buttons are distinguishable. Retry: "Retry <task title>" (new, not on a board). Sheet Close: "Close".

**Keyboard**
- Enter or Space on the queue chip (or the phone status chip) opens the list; focus moves to the first row's action. Tab moves through the row actions in run order.
- Escape closes the Popover or Sheet and returns focus to the chip that opened it. Clicking outside the Popover also closes it (light dismiss).
- After "Cancel", focus moves to the next row's action, or the previous one if it was the last; when the list empties, focus moves to `main#stage`.
- The Toast's "Open" is reachable with F6 (S1.9).

**Acceptance criteria**
- [ ] The chip renders only when the queue count is above 0; its count and state are in its visible text and its accessible name, and state is never shown by colour alone (each state has its own icon and words).
- [ ] Desktop and tablet: the list is a shadcn Popover (Radix) anchored to the chip, non-modal; the page behind stays usable.
- [ ] Phone: the Sheet is a shadcn Drawer (Radix Dialog) named by its heading (`role="dialog"`, `aria-modal="true"`, `aria-labelledby` on the h2), with a visible Close; Back closes it.
- [ ] Rows are listed first in, first out, and run in that order on reconnect; draining starts within seconds of the connection returning, without user action.
- [ ] "Cancel" removes the job from the device's queue; it never runs and nothing is sent to the cloud for it.
- [ ] Rate-limited tasks retry with exponential backoff up to 5 attempts; after the fifth failure the task is parked, the chip turns to "needs attention", and "Retry" re-queues it with the attempt count reset.
- [ ] Only cloud tasks are queued. Tasks the device can run (hints, explanations, grading with a ready local model) never appear here. On a phone there is no local model, so hints, explanations and grading asked for offline are cloud tasks and do appear here, with RunBadge "Will run when online".
- [ ] Allowance reached: waiting tasks are kept, not run and not dropped; they run when the allowance resets or an admin raises it.
- [ ] When a task finishes, its result carries RunBadge "Cloud"; the Toast's "Open" goes to that result (for example the Snap & Solve worked solution).
- [ ] Count changes, cancellations and parked tasks are announced once through the shell's `#sr-status` live region; retries are not announced; the done Toast is announced politely.
- [ ] Under `pointer: coarse` the chip, each Cancel and Retry, and Close are at least 44 px; the Sheet's bottom padding includes the safe-area inset.
- [ ] 320 px width and 200% zoom: the Popover is no wider than the viewport minus 16 px gutters, titles and meta wrap, no horizontal page scroll.
- [ ] Forced colours: the chip keeps a visible border and its icon; row actions keep their outlines.
- [ ] Reduced motion: the running spinner is replaced by a static sync icon; the Popover and Sheet appear without movement.

## Wave 2 · Material to pack

### S2.1 New pack: add sources

| | |
|---|---|
| Boards | `W2-AddSources`, `W2-AddSources-Tablet`, `W2-AddSources-States` (includes the on-device Quick outline panel) |
| Who sees it | Teachers (group or organisation workspace) and anyone in their Personal workspace (from Library "Add sources", Today "Add your own notes", Guest start) |
| Route | `/w/:wid/builder/new` |
| Wave · priority | 2 · Must (from the feature map: Source upload: PDF, slides, images, audio, video, URL; Subject profiles for any discipline). Quick outline: Should (Instant outline preview) |
| Purpose | Collect the material and settings for a pack, optionally check on the device that the material was read right, then start the one heavy cloud task: building the pack. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button tooltip badge kbd dropdown-menu popover drawer sheet sonner breadcrumb field input label form select checkbox card item progress alert scroll-area spinner`. Hand-built: StatusBar and phone Dock (from S1.9), UploadDropzone (on `card`, file `input`, `item`, `progress`), Panel (`<aside>` with `scroll-area`), StreamText, RunHint. |

**Layout regions**
- Desktop (board 1440 × 1180, stage scrolls): teacher shell, Dock "Pack Builder" current. Stage: Breadcrumb, page head, settings grid (Pack title across three columns, then Subject (free text), Level (optional: Beginner, Intermediate, Advanced) and Language, then an Answer style chip), "Sources" section (UploadDropzone, file list, Add a link), "What to include" section (2-column checkbox grid), footer Card (summary left; actions right: "Save draft", the RunHint "Uses the cloud", "Build pack"). Quick outline is a side Panel (380 px) beside the Stage when open.
- The settings grid (3 columns) drops to 2 columns below 880 px and to 1 column below 560 px of stage width; the checkbox grid drops to 1 column below 560 px (container queries on the stage).
- Tablet portrait: same stage; command trigger basis 200 px; no Panel drawn. Quick outline opens as a Panel over the Stage.
- Phone (no board): one column; settings fields stack; Quick outline opens as a Sheet; footer actions stack full width with the RunHint above "Build pack". Phones run no on-device model, so "Preview outline" carries RunHint "Uses the cloud" and the outline carries RunBadge "Cloud".

**Components**: Breadcrumb, TextField, Select, UploadDropzone, List (file list), Checkbox, Card, Button, IconButton, Panel, Sheet (phone), StreamText, RunBadge (results only), RunHint, Banner, Icon.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Empty | New pack, no sources | UploadDropzone with "Drop files here", "PDF, slides, photos of notes, lecture audio or video", Button "Choose files"; line "Add at least one source to build."; "Build pack" disabled. |
| Dragging files | Files over the window | Dropzone `primary` edge and fill: "Drop to add 2 files", "They stay on this device. Their content is sent once to build the pack." |
| Reading a file | File added, being checked locally | File row meta "Reading…" with a small Progress bar (UploadDropzone card copy). |
| Files ready | Files added | File rows: type tag ("PDF", "IMG", "URL"), name, meta ("38 pages · Ready", "Photo of notes · Ready", "Link · read when the build starts"), remove IconButton. |
| File problems | Too large or unsupported | Row in `danger`: "This video is longer than the build can read in one go. Upload a shorter clip or split it." (MP4); "Zip files can't be read. Add the files inside it instead." (ZIP). Remove IconButton "Remove". |
| Quick outline streaming | Teacher presses "Preview outline" | Panel "Quick outline": intro, StreamText list with caret, status "Writing on this device…", Button "Stop" (stop icon). |
| Quick outline done | Stream finished | Full list; footer left "From pages 1–9 only", right RunBadge "On this device". |
| Quick outline stopped | "Stop" pressed | Partial list kept, muted; status "Stopped" with Button "Retry" (StreamText card copy). |
| Quick outline in the cloud | Local model not ready, online (Kernel rule 6) | Status "Asking the cloud…"; RunBadge "Cloud"; intro "A short outline of the first section, so you can check we read your material right before the full build." (new, not on a board). |
| Quick outline unavailable | Offline and no local model | "Preview outline" disabled; hint "Quick outline needs offline tutoring on this device, or a connection." (new, not on a board). On a phone: "Quick outline needs a connection on this phone." (new, not on a board). |
| Offline | No connection | Card with Banner (`neutral`): title "Building a pack needs the internet", text "Your sources are saved here. Start the build now and it runs when you're back online."; row: RunBadge "Will run when online", Button "Build when online" (primary). |
| Cloud allowance reached | Workspace over its advisory monthly limit | Card with Banner (`warning`): title "Your workspace has used this month's cloud allowance", text "This advisory limit pauses pack builds until it resets on 1 December. An admin can raise it. Learners can keep studying published packs."; row: Link "Ask an admin", "Build pack" disabled. (Date is sample data.) |
| Draft saved | "Save draft" pressed | Toast "Draft saved" (new, not on a board); the pack appears under Library "Drafts" with "Draft · not built". |

**Copy**
- Breadcrumb: "Pack Builder", "New pack".
- Head "New pack"; sub "Add the material you teach from. The cloud builds the pack once; your learners then study it on their devices."
- Field labels: "Pack title", "Subject" (free text; sample "Contract law"), "Level (optional)", "Language", and an "Answer style" chip. The chip is worked out from the material and edited by choosing one of five: Calculations, Facts and concepts, Written answers, Code, Language practice. There is no list of subjects. Internal subject profiles stay behind the chip (`PROFILE_FOR_STYLE`).
- Section "Sources": dropzone strings as above; Buttons "Choose files" and "Paste text" (ghost); field "Add a link", placeholder "https://", Button "Add link". Remove buttons: "Remove <file name>", "Remove link".
- Section "What to include" (label, then sub-line): "Explanations at three levels" / "Simple, standard and deep" (checked, disabled); "Questions, hints and rubrics" / "Hints never give the final answer" (checked, disabled); "Diagrams" / "Drawn as clean line art" (checked); "Audio lessons" / "A narrated lesson and a two-teacher discussion" (unchecked); "Check facts and add references" / "Uses web search" (checked); "Check numeric answer keys" / "Runs the maths to confirm each answer" (checked).
- Footer Card: "Ready to build"; "3 sources. Building uses the cloud once. You can leave this page; the build keeps going." (source count is sample data; no allowance figure); Buttons "Save draft" (ghost), then RunHint "Uses the cloud" (cloud glyph and words, not a button), then "Build pack" (primary, large).
- Quick outline Panel: heading "Quick outline"; Close "Close quick outline"; intro "A short outline of the first section, written on this device so you can check we read your material right before the full build."; footer note "The full build reads every page and writes the pack in the cloud, once. Every learner then uses that same pack."
- Trigger Button: "Preview outline" (label taken from the states board trigger; placement not drawn, see review gaps).

**Keyboard**
- "Choose files" is the keyboard path to add files (the dropzone itself is not focusable); "Paste text" opens a text area (not designed).
- Enter in "Add a link" adds the link.
- Opening the Quick outline Panel moves focus to its heading; Escape closes it and returns focus to "Preview outline"; Escape while streaming stops the stream first.
- Tab order: title, profile, level, language, Choose files, Paste text, file remove buttons, link field, Add link, checkboxes, Save draft, Build pack.

**Acceptance criteria**
- [ ] "Build pack" is disabled until at least one source is Ready and no file is in error.
- [ ] Original files stay on the device (OPFS); only their content is sent when the build starts.
- [ ] Files over the per-request limit are split by pages where possible; files that can't be split show the row error and never start a build.
- [ ] "Build pack" creates the pack draft, starts the build job and navigates to S2.2 (`/w/:wid/builder/:packId/build`).
- [ ] Offline: "Build pack" is replaced by "Build when online"; pressing it queues the build (QueueIndicator count +1, RunBadge "Will run when online") and the build starts within seconds of reconnecting.
- [ ] Allowance reached: "Build pack" is disabled and the Banner shows; studying published packs is unaffected.
- [ ] Before the build, "Build pack" carries the RunHint "Uses the cloud" (not a RunBadge, not focusable, its text part of the button's description via `aria-describedby`).
- [ ] Teachers never see allowance figures here: no share used, no task count and no money estimate. The only allowance copy is the "Cloud allowance reached" Banner, which has no numbers.
- [ ] "Preview outline" carries a RunHint for the route it will use: "Runs on this device" when the local model is ready, "Uses the cloud" otherwise (new placement, not on a board). The finished outline carries a RunBadge.
- [ ] Quick outline runs through `kernel.stream` on the extracted text of the first section only; the footer RunBadge matches the trace target; the first status line appears within 0.4 s; the first words appear within 3 s on a capable device with the model warm.
- [ ] Quick outline output streams at on-device speed (about 40 characters a second) and is capped to the first section ("From pages 1–9 only" reflects the real page range).
- [ ] If the pack Language is not English, Quick outline runs in the cloud with the copy "On-device answers are in English, so the cloud answered this one." as the RunBadge reason.
- [ ] The Quick outline container is `aria-live="polite"` with `aria-busy="true"` while streaming and announces once when done.
- [ ] File status changes are announced politely through `#sr-status`; each row error is linked to its remove button and row with `aria-describedby`.
- [ ] Tablet: Panel opens over the Stage; phone: Sheet (modal dialog named "Quick outline", visible Close).
- [ ] Under `pointer: coarse` every control, including "Remove" IconButtons and checkboxes, has a 44 px target.
- [ ] Grids reflow at 880 px and 560 px of stage width; with the Quick outline Panel open on desktop, the stage narrows and the settings grid reflows instead of overflowing.
- [ ] 320 px width and 200% zoom: one column, long file names wrap, no horizontal page scroll.
- [ ] Forced colours: the dropzone dashed edge, checkbox states, the row error icon and the RunHint glyph stay visible.
- [ ] Reduced motion: no streaming caret blink, no dropzone animation.

### S2.2 Build progress

| | |
|---|---|
| Boards | `W2-Build` (titled "same flow at a medical college": sample pack Cardiac output and its regulation), `W2-Build-States` |
| Who sees it | The teacher (or Personal-workspace owner) who started the build |
| Route | `/w/:wid/builder/:packId/build` |
| Wave · priority | 2 · Must (from the feature map: Pack generation) |
| Purpose | Show the cloud build as named steps with their own status, show what's ready so far, and make it clear that leaving, closing the tab or going offline loses nothing. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button tooltip badge kbd dropdown-menu popover drawer sheet sonner breadcrumb card item alert alert-dialog progress spinner`. Hand-built: StatusBar and phone Dock (from S1.9), StepProgress (on `item` and `spinner`). |

**Layout regions**
- Desktop: teacher shell, Dock "Pack Builder" current. Stage: Breadcrumb, page head with "Cancel build" (ghost) on the right, optional Banner, then a 3:2 grid: left Card with StepProgress and the safe-to-leave line; right Card "Ready so far" with a List and a block Button.
- Tablet and narrow windows: the grid becomes one column below 880 px of stage width, StepProgress first (no tablet board).
- Phone: one column, as tablet (no phone board).

**Components**: Breadcrumb, StepProgress, Card, List, Button, Banner, Dialog (cancel confirm), Progress, Toast, RunBadge, Icon.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Running | Build in progress | Steps: "Reading" / "Lecture slides (46 slides) and a 32-minute lecture recording" / "Done"; "Outlining" / "9 concepts found" / "Done"; "Writing questions" / "Section 4 of 9 · Afterload" / "Running"; "Drawing diagrams" / "Waiting"; "Recording audio lessons" / "Waiting"; "Checking answers and facts" / "Waiting". Under the steps: "You can keep working. If you close this tab, we'll pick up where we left off." |
| Ready so far | Sections finished | Card "Ready so far", count "3 of 9 concepts"; rows with success tick: "Cardiac output" / "4 questions · 3 explanations", "Stroke volume" / "5 questions · 3 explanations", "Preload and the Frank–Starling law" / "4 questions · 3 explanations"; current row with spinner "Afterload" / "Writing…"; Button "Review what's ready". |
| A section failed | 5 tries without an answer | Step "Writing questions" failed: "Section 6, Venous return, didn't finish: the cloud was busy after 5 tries." + Link button "Try this section again"; status "Failed". |
| Paused offline | Connection lost during the build | Banner (`neutral`): "Paused while you're offline" / "The build continues from section 4 when you're back online. Nothing is lost."; running step detail "Section 4 of 9 · Afterload" + RunBadge "Will run when online"; status "Paused". |
| Busy, retrying | Rate-limited by the cloud | Running step shows spinner, "Writing questions", "Busy right now. We'll retry in a moment." |
| Resumed after closing | Teacher reopens Pack Builder | Toast (`role="status"`, refresh icon) "Picked up your build where it stopped: section 4 of 9." |
| Skipped step | An optional step can't run (for example audio fails) | Step status "Skipped" with its reason (StepProgress card); audio copy "Skipped. The pack works without audio lessons." (new, not on a board). |
| Ready to review | All steps done | Card: success icon, heading "Your pack is ready to review", text "9 concepts · 36 questions · 7 diagrams · 2 audio lessons. 2 items need your review before publishing.", Button "Review pack" (primary). |
| Can't be published yet | Pack failed validation | Banner (`danger`): "Two sections didn't build" / "Sections 6 and 7 failed after 5 tries. Try them again, or remove them and publish the rest."; Button "Try again". |
| Cancel build | "Cancel build" pressed | Destructive confirm Dialog "Cancel this build?" / "Sections that are ready stay in the draft. You can build the rest later." with "Keep building" (focused on open) and "Cancel build" (new, not on a board). |

**Copy**
- Breadcrumb: "Pack Builder", "<pack title>".
- Head "Building your pack"; sub "<pack title> · <subject> · <level>" (board: "Cardiac output and its regulation · Medicine · MBBS Year 1").
- Step names: "Reading", "Outlining", "Writing questions", "Drawing diagrams", "Recording audio lessons", "Checking answers and facts". Statuses: "Done", "Running", "Waiting", "Paused", "Failed", "Skipped".
- Steps shown depend on S2.1 choices: "Drawing diagrams" only with Diagrams; "Recording audio lessons" only with Audio lessons; "Checking answers and facts" only with either check.

**Keyboard**
- Tab order: Breadcrumb, Cancel build, any Banner action, "Try this section again" links, "Review what's ready" / "Review pack".
- When the build finishes, focus does not move; the Ready card is announced.

**Acceptance criteria**
- [ ] Each step's status maps to the job queue state and the §3.8 categories: Running/Busy = retrying, Paused = queued for later, Failed = needs your attention. No raw error text is shown.
- [ ] Busy uses exponential backoff (5 attempts) before a section is marked Failed; "Try this section again" retries only that section.
- [ ] Closing the tab and reopening Pack Builder resumes from the last checkpoint and shows the Resumed Toast.
- [ ] Offline: the Banner shows, the running step shows "Paused" with RunBadge "Will run when online", and the build resumes on reconnect without user action.
- [ ] Allowance reached mid-build: remaining steps pause with the S2.1 Banner (`warning`) "Your workspace has used this month's cloud allowance" / "This advisory limit pauses pack builds until it resets on 1 December. An admin can raise it. Learners can keep studying published packs." (reuse); finished sections are kept.
- [ ] "Cancel build" opens a shadcn AlertDialog (Radix): `role="alertdialog"`, labelled by its title and described by its text. "Keep building" (the AlertDialog Cancel) gets focus on open, so Enter right after opening never cancels; Escape equals "Keep building" and focus returns to "Cancel build".
- [ ] "Review what's ready" opens S2.3 for the first finished concept while the build continues.
- [ ] The Ready to review card's counts come from the assembled draft; "Review pack" opens S2.3 at the first item that needs review.
- [ ] Step status changes are announced politely (one announcement per step change, not per detail update): the step list is `aria-live="polite"`, or the shell's `#sr-status` carries the change.
- [ ] The build's results show where they ran: the Checks panel (S2.3) shows RunBadge "Cloud" on the "Built" row.
- [ ] Progress bars use the default tone (not the device or queued tones) and each has `role="progressbar"` with a value and a name, or is hidden from assistive technology when adjacent text states the value.
- [ ] The 3:2 grid stacks below 880 px of stage width (container query), so it also stacks when a Panel narrows the stage.
- [ ] Under `pointer: coarse` all buttons and "Try this section again" are at least 44 px.
- [ ] 320 px width and 200% zoom: one column, step details wrap, no horizontal page scroll.
- [ ] Forced colours: step status icons and words stay visible; the failed step keeps its alert icon.
- [ ] Reduced motion stops spinners from rotating (static icon plus status word).

### S2.3 Pack review: concept editor

| | |
|---|---|
| Boards | `W2-Review-Concept` (includes the outline nav and Checks panel shared by S2.3–S2.5) |
| Who sees it | Teachers and Personal-workspace owners reviewing a draft version |
| Route | `/w/:wid/builder/:packId/review/concept/:itemId` |
| Wave · priority | 2 · Must (from the feature map: Review and regenerate items) |
| Purpose | Read and edit each concept of the draft (summary, explanation at three levels, prerequisites, source), regenerate it in the cloud, and see every check that blocks publishing. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button tooltip badge kbd dropdown-menu popover drawer sheet sonner breadcrumb tabs field input textarea toggle-group alert item scroll-area spinner`. Hand-built: StatusBar and phone Dock (from S1.9), Panel (`<aside>` with `scroll-area`; `sheet` on tablet), outline nav, StreamText, RunHint, citation link, formula span. |

**Layout regions**
- Desktop: teacher shell with the Checks Panel on the right (`app--panel`). Stage is edge to edge (no stage padding): left outline nav 280 px (`surface`, right hairline, scrolls), centre editor (scrolls, 24 × 32 px padding, content max 760 px).
- Outline nav (shared by S2.3–S2.5, a `nav` named "Pack outline"): overline "Outline" with count "12 concepts"; one row per concept with a status icon and meta: check icon (no meta) = OK; edit icon + "Edited"; warning alert icon + "Needs review". Current row: soft primary fill, primary text, 600, `aria-current="true"`. Divider, overline "Whole pack", rows "All questions" (48), "Diagrams" (6), "Sources" (3).
- Checks Panel (shared by S2.3–S2.5): heading "Checks"; Banner (`warning`) with count; List of check items (each links to its item); trace list "Concepts", "Questions", "Diagrams", "Built"; footer Button "Publish…".
- Centre: Breadcrumb "Pack Builder › Linear equations › Review", overline "Draft · version 1", h1 concept name, actions "Regenerate" (refresh icon, small) and "Mark reviewed" (check icon, small); in-page Tabs "Concept", "Questions 5", "Diagram", "Worked examples 2"; then the Concept tab fields.
- Tablet (no board): outline nav collapses behind a "Outline" button that opens it as a Panel over the Stage; Checks Panel opens over the Stage from a "Checks" button (new, not on a board).
- Phone (no board): not a target for review; the route shows the same content in one column with outline and checks as Sheets (new, not on a board).

**Components**: Breadcrumb, Tabs, TextField, TextArea (rich text, reading face), ConceptChip, Button, Panel, Banner, List, RunBadge, StreamText, Icon. Screen-specific: segmented level control (Simple / Standard / Deep, `role="radiogroup"`), citation link (`cite`), formula span.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Open a concept | Summary field, explanation at the chosen level, "Builds on", "Source". |
| Level switched | Segmented control | The editor shows that level's text; accessible name "Simple explanation", "Standard explanation" or "Deep explanation". |
| Edited | Any change saved | Outline row shows edit icon + "Edited". |
| Regenerating | "Regenerate" pressed, online | StreamText status "Asking the cloud for a new version of this concept…" (new, not on a board; pattern from the question editor) in place of the explanation; result shows RunBadge "Cloud" and Buttons "Keep new version" and "Keep mine" (new, not on a board). |
| Regenerate offline | "Regenerate" pressed offline | StreamText queued card: RunBadge "Will run when online", "You're offline. This will run when you're back online.", Button "Cancel". |
| Regenerate, allowance reached | Cloud allowance used up | "Regenerate" disabled with Tooltip "Your workspace has used this month's cloud allowance" (new, not on a board). |
| Marked reviewed | "Mark reviewed" pressed | Outline row shows check icon, meta cleared; button becomes "Reviewed" (pressed) (new, not on a board). |
| Checks blocking | Unresolved checks | Panel Banner (`warning`) "2 things need your review" / "Resolve them to publish."; "Publish…" disabled. |
| Checks clear | All resolved (board: the Checks panel behind the `W2-Publish` dialog) | Panel Banner (`success`, check icon) "Ready to publish" / "Every answer key is confirmed and every concept is reviewed."; check items removed; trace "Concepts" "12", "Questions" "48 · all answer keys confirmed", "Diagrams" "6"; "Publish…" enabled (opens S2.6). |

**Copy**
- Field "One-line summary" (sample value "Undo the operations around x in reverse order: addition or subtraction first, then multiplication or division.").
- Label "Explanation"; level options "Simple", "Standard", "Deep" (group name "Level").
- Sample explanation (Standard): "A two-step equation has two operations around the variable, like 3x + 5 = 17. To solve it, undo them in reverse order. First undo the addition by subtracting 5 from both sides, which gives 3x = 12. Then undo the multiplication by dividing both sides by 3, so x = 4." / "Check by putting 4 back in: 3 × 4 + 5 = 17." with citation "p. 14".
- "Builds on": ConceptChip "One-step equations" + Button "Add" (ghost, plus icon).
- "Source": "Algebra-1-Chapter-4.pdf, pages 13–15 · board-notes-two-step.jpg".
- Checks items: "Q14 answer key didn't match the maths" / "Variables on both sides · checked by running the calculation"; "Word problems: no diagram" / "The drawing failed. Redraw or leave it out."
- Checks trace: "Concepts" 12; "Questions" "48 · 46 answer keys confirmed"; "Diagrams" "5 of 6"; "Built" RunBadge "Cloud" + "once, for every learner".
- Footer Button "Publish…".

**Keyboard**
- Tabs: arrow keys move between tabs, Home/End jump; the segmented control is a radio group (arrows change level).
- Outline nav rows are links; Tab moves from outline to editor to Checks Panel (Panel is not modal on desktop).
- Ctrl/Cmd+Enter in a field does nothing special; changes save automatically.

**Acceptance criteria**
- [ ] Edits save to the draft version automatically and are never written to a published version.
- [ ] Regenerate runs a cloud task (Kernel rule 1, pack templates) and the result carries RunBadge "Cloud"; the teacher's text is kept until they choose.
- [ ] Offline: Regenerate queues with RunBadge "Will run when online" and the QueueIndicator count rises; editing still works offline and syncs later.
- [ ] Allowance reached: Regenerate is disabled with its reason; editing is unaffected.
- [ ] Each Checks item links to its item and focuses the field at fault.
- [ ] "Publish…" is disabled while any blocking check is unresolved; its disabled reason is exposed (Tooltip and `aria-describedby`).
- [ ] The citation "p. 14" opens the source at that page.
- [ ] Outline status icons are never colour alone: each has its icon and meta word.
- [ ] Regenerated text is announced once when done (`aria-live="polite"`).
- [ ] "Regenerate" carries the RunHint "Uses the cloud" before it runs (new placement, not on a board); the RunBadge "Cloud" appears only on the regenerated result.
- [ ] The level control is a single-choice segmented group: arrow keys move the choice only while it has focus; the checked level is shown by more than a fill (border and weight), and keeps an outline in forced colours.
- [ ] 200% zoom: outline nav and Checks Panel collapse to buttons (tablet pattern) rather than squeezing the editor below 320 px; at 320 px width there is no horizontal page scroll.
- [ ] Under `pointer: coarse` outline rows, tabs, level options and actions are at least 44 px; the citation "p. 14" gets a 44 px hit area.
- [ ] Forced colours: outline status icons, the current outline row and the selected tab keep visible outlines or icons.

### S2.4 Pack review: question editor

| | |
|---|---|
| Boards | `W2-Review-Question` |
| Who sees it | Teachers and Personal-workspace owners reviewing a draft version |
| Route | `/w/:wid/builder/:packId/review/question/:itemId` |
| Wave · priority | 2 · Must (from the feature map: Review and regenerate items); answer-key check: Should (Answer-key verification) |
| Purpose | Fix or regenerate one question: stem, options and correct answer, type, difficulty and concept, and its hint ladder, with the answer-key and hint checks shown where they apply. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button tooltip badge kbd dropdown-menu popover drawer sheet sonner breadcrumb alert select field input textarea radio-group item scroll-area spinner`. Hand-built: StatusBar and phone Dock (from S1.9), Panel and outline nav (from S2.3), HintLadder (editing form, on `card` and `button`), StreamText, RunHint. |

**Layout regions**
- Same shell, outline nav and Checks Panel as S2.3 (outline current row: "Variables on both sides", flagged).
- Centre: Breadcrumb, overline "Draft · version 1", h1 "Variables on both sides · Question 14", actions "Regenerate this question" (refresh icon, small) and "Delete" (trash icon, small, ghost). Then: answer-key Banner, a 3-column row (Type, Difficulty, Concept), Question TextArea, Options fieldset, Hint ladder.

**Components**: Breadcrumb, Banner, Select, ConceptChip, TextArea, Radio, TextField, IconButton, HintLadder (editing form), Button, StreamText, RunBadge, Toast.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Answer key mismatch | Verify step flagged the key | Banner (`warning`): "The answer key didn't match the maths" / "Running the calculation gives x = 3, but the key says x = 5. Fix the key or the question."; action "Use x = 3". |
| Key fixed | "Use x = 3" pressed or the key changed to the computed answer | Banner removed; the matching option is marked correct; Checks item resolved. |
| Hint too close | A hint is judged too close to the answer | Under the ladder (alert icon): "Hint 3 is very close to the answer. Hints should leave the last step to the learner." |
| Regenerating | "Regenerate this question" pressed | Stem and options are replaced by StreamText status with dots: "Asking the cloud for a new version of this question…" (copy in `gen/w2.js`, not on a board). Result shows RunBadge "Cloud". |
| Regenerate offline | Offline | Queued card: RunBadge "Will run when online", "You're offline. This will run when you're back online.", "Cancel". |
| Deleted | "Delete" pressed | Question removed from the draft; Toast "Question 14 deleted" with "Undo" (new, not on a board). |

**Copy**
- Field labels: "Type" (sample "Multiple choice"), "Difficulty" ("Medium"), "Concept" (ConceptChip "Variables on both sides"), "Question" (sample "Solve for x: 5x − 4 = 2x + 5").
- Options legend: "Options (choose the correct one)"; option keys "A"–"D"; radio names "Correct answer A"…; field names "Option A"…; remove buttons "Remove option A"…. Sample options "x = 3", "x = 5" (marked correct), "x = 1/3", "x = −3".
- Hint ladder label "Hint ladder"; note "Hints must stop before the final answer"; hint fields "Hint 1"–"Hint 3"; samples "Get all the x terms on one side first. What could you subtract from both sides?", "After subtracting 2x, you have 3x − 4 = 5. What do you do with the −4?", "Now you have 3x = 9. One step left."
- "Add option" Button (ghost, plus icon) after the last option (new, not on a board).

**Keyboard**
- Options: arrow keys move the correct-answer radio within the group; Tab goes to each option text and its remove button.
- Hints: each hint is a text field in order; at most three.
- Delete: Ctrl/Cmd+Z right after delete equals Undo (new, not on a board).

**Acceptance criteria**
- [ ] The answer-key Banner renders only when the Verify step (cloud code execution) flagged this question; its numbers come from that result and it carries RunBadge "Cloud" (new placement, not on a board).
- [ ] The key is never changed silently: only "Use x = 3" or a teacher edit changes it.
- [ ] At most 3 hints; the hint-closeness warning shows the hint number at fault and blocks publishing until edited or dismissed (dismiss is not designed; see review gaps).
- [ ] Regenerate runs in the cloud and keeps the teacher's version until they choose; queued when offline; disabled with reason when the allowance is used up.
- [ ] Multiple choice requires exactly one correct option; removing the correct option requires choosing another before leaving (error copy "Choose the correct answer." (new, not on a board)).
- [ ] All changes save to the draft automatically, offline too.
- [ ] The answer-key Banner and hint warning are announced politely when they appear or clear.
- [ ] "Regenerate this question" carries the RunHint "Uses the cloud" before it runs (new placement, not on a board); only the regenerated result carries RunBadge "Cloud".
- [ ] Each option field, hint field and the hint warning are linked: the warning is referenced from "Hint 3" with `aria-describedby`.
- [ ] The Type, Difficulty and Concept row (3 columns) drops to 2 columns below 880 px and to 1 column below 560 px of stage width.
- [ ] 200% zoom and 320 px reflow: the row stacks and there is no horizontal page scroll.
- [ ] Under `pointer: coarse` radios, remove buttons and actions have 44 px targets.
- [ ] Forced colours: the correct-answer radio keeps a visible checked mark (system highlight), and the warning icons stay visible.

### S2.5 Pack review: diagram editor

| | |
|---|---|
| Boards | `W2-Review-Diagram` (titled "medical college pack") |
| Who sees it | Teachers and Personal-workspace owners reviewing a draft version |
| Route | `/w/:wid/builder/:packId/review/diagram/:itemId` |
| Wave · priority | 2 · Must (from the feature map: Diagrams as code (SVG, Mermaid)) |
| Purpose | Check a diagram the cloud drew as line art (SVG), edit its screen-reader description and caption, edit the code, redraw it, or remove it. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button tooltip badge kbd dropdown-menu popover drawer sheet sonner breadcrumb card field input textarea alert skeleton item scroll-area spinner`. Hand-built: StatusBar and phone Dock (from S1.9), Panel and outline nav (from S2.3), DiagramFrame zoom, StreamText, RunHint; "Edit as code" is a native `details`. |

**Layout regions**
- Same shell, outline nav and Checks Panel as S2.3 (board sample: "Cardiac output and its regulation", outline shows "9 concepts", current row "Preload and the Frank–Starling law"; outline rows "Afterload" and "Venous return" show "Needs review"; workspace St Mary's Medical College, Teacher).
- Centre: Breadcrumb, overline "Draft · version 1", h1 "Preload and the Frank–Starling law · Diagram", actions "Redraw" (refresh icon, small) and "Remove diagram" (trash icon, small, ghost). Then a 2-column grid: left DiagramFrame (min height 320 px) with caption row; right: description TextArea, Caption field, "Edit as code" disclosure.

**Components**: Breadcrumb, DiagramFrame, RunBadge, TextArea, TextField, Button, Card (inset `details`), StreamText, Toast, Banner.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Diagram built | DiagramFrame; caption row "Drawn by the cloud as line art" + RunBadge "Cloud". |
| Redrawing | "Redraw" pressed | DiagramFrame Skeleton with status "Asking the cloud…" (README copy). Result keeps RunBadge "Cloud". |
| Redraw offline | Offline | Queued card in the frame: RunBadge "Will run when online", "You're offline. This will run when you're back online.", "Cancel". |
| Drawing failed | Build or redraw returned invalid SVG | Frame shows "This diagram didn't build. The explanation still has everything you need." (DiagramFrame card) with "Redraw" and "Remove diagram"; Checks item "<concept>: no diagram" / "The drawing failed. Redraw or leave it out." |
| Description missing | Description field empty | Field error "Add a description. Learners who can't see the diagram rely on it." (new, not on a board); blocks publishing. |
| Code invalid | Edited code fails sanitising or parsing | Error under the code: "This code can't be drawn. Undo your last change or redraw." (new, not on a board); preview keeps the last valid drawing. |
| Removed | "Remove diagram" pressed | Toast "Diagram removed" with "Undo" (new, not on a board); Checks item for this concept resolves. |

**Copy**
- Description field label "Description for screen readers"; hint "Required. Learners can switch the diagram to this text." Sample: "Graph of stroke volume against end-diastolic volume. The normal heart's curve rises steeply, then levels off. A failing heart's curve sits lower and flatter."
- Caption label "Caption"; sample "More filling stretches the muscle, so it contracts harder, up to a limit."
- Disclosure summary "Edit as code".
- Sample diagram labels: axes "End-diastolic volume (preload)", "Stroke volume"; series "Normal heart", "Failing heart". SVG accessible name: "Frank–Starling curve: stroke volume rises with end-diastolic volume and levels off".
- Checks Panel on this board: Banner "1 thing needs your review" / "Resolve them to publish."; check item "Venous return: no diagram" / "The drawing failed. Redraw or leave it out."; trace "Concepts" "9", "Questions" "36 · all answer keys confirmed", "Diagrams" "6 of 7", "Built" RunBadge "Cloud" + "once, for every learner".

**Keyboard**
- "Edit as code" is a native `details` disclosure (Enter or Space toggles).
- DiagramFrame zoom: arrows pan when zoomed (DiagramFrame card).

**Acceptance criteria**
- [ ] The SVG is sanitised (DOMPurify SVG profile: no scripts, external references or event handlers) before render, both from the build and after code edits.
- [ ] The SVG has `role="img"` with the description text as its accessible name; the description is required to publish.
- [ ] Redraw is a cloud task with RunBadge "Cloud"; offline it queues with "Will run when online"; with the allowance used up it is disabled with its reason.
- [ ] Drawn with `dg-*` theme classes so it reads in Light, Dark and High contrast themes.
- [ ] Remove diagram resolves the "no diagram" check and the concept publishes without a diagram.
- [ ] Changes save to the draft automatically.
- [ ] "Redraw" carries the RunHint "Uses the cloud" before it runs (new placement, not on a board); the drawn result keeps RunBadge "Cloud" in the caption row.
- [ ] The check item for this concept reads "<concept>: no diagram" with the real concept name (board: "Venous return: no diagram"), and the trace counts come from this pack (board: 9 concepts, 36 questions, 6 of 7 diagrams).
- [ ] The two columns stack below 560 px of stage width, diagram first; at 320 px width and 200% zoom there is no horizontal page scroll and the diagram scales to the column.
- [ ] Under `pointer: coarse` actions and the disclosure summary are at least 44 px.
- [ ] Forced colours: the diagram's lines stay visible (strokes use the system text colour) and the frame edge stays visible.

### S2.6 Publish and versions

| | |
|---|---|
| Boards | `W2-Publish`, `W2-Publish-States` |
| Who sees it | Teachers and Personal-workspace owners (publish); learners see the new-version Banner (S2.7) |
| Route | Publish Dialog: `?publish=1` on a review route; Published card and Version history: pack page (route for the Versions tab is not in the route table; see review gaps) |
| Wave · priority | 2 · Must (from the feature map: Publish and offline sync); versions: Should (Pack versions and update prompts); share by link: Should, off unless an owner allows it in Policy (Sharing: private, workspace, copy by link) |
| Purpose | Publish an immutable version to the right people, saying who gets it and what happens next, then track delivery and start the next version. |
| shadcn/ui | `pnpm dlx shadcn@latest add dialog drawer radio-group checkbox field input label form button card progress item alert badge sonner spinner tooltip`. Hand-built: none (the "Published" tag is `badge`; card-style radio options are a `radio-group` customisation). |

**Layout regions**
- Publish Dialog: 560 px wide, centred over a scrim on the review screen. Behind it, the Checks panel shows the clear state (S2.3 "Checks clear": "Ready to publish"). Head title + Close; body: meta line, "Who gets it" radio group, inset Card of batch checkboxes (shown for "Batches I choose"), optional "What's in this version" field, consequence paragraph; footer Cancel + primary.
- Phone: the Dialog becomes a full-height Sheet (no board).
- Published card and Version history sit on the pack page (teacher view).

**Components**: Dialog, Sheet (phone), Radio, Checkbox, TextField, Button, Card, Progress, List, Banner, Toast, Icon. Screen-specific: tag ("Published").

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Blocked | "Publish…" while checks are unresolved | Dialog "Fix 2 things before publishing"; List with links "Q14 answer key didn't match the maths", "Word problems: no diagram" (chevron icons). Close IconButton "Close" (new, not on a board). |
| Ready to publish | Checks clear, "Publish…" pressed | Dialog title "Publish version 1?"; meta "Linear equations · 12 concepts · 48 questions · 6 diagrams"; radio group ("Batches I choose" checked by default; "Anyone with the link" disabled) and batches as in Copy; consequence "38 learners get version 1 the next time they sync. Published versions can't be edited; to change something later, publish version 2. Progress carries over between versions."; footer "Cancel" (ghost), "Publish to 2 batches" (primary). |
| Publishing | After confirming | Body "Publishing version 1 to Batch 8A and Batch 8B…"; "Cancel" disabled; primary "Publishing…" with spinner, `aria-busy="true"`. |
| Publish failed | Write failed | Banner (`danger`) in the Dialog: "That didn't work. Try again." (README copy); buttons enabled again. |
| Published | Pack page after publishing | Card heading "Version 1 is published" + tag "Published" (check icon); text "Learners get it on their next sync. 12 of 38 have it on their devices so far."; Progress (32%); Buttons "Assign with a due date" (primary, small), "Edit as version 2" (small, ghost). No "Copy share link" button. |
| Version history | Pack page, Versions tab | List: "v2" / "Draft · Added word problems" / "Edited today by Riya Kapoor" + Button "Review"; "v1" / "Published 14 Nov" / "Batches 8A, 8B · 38 learners". |
| Learner: new version | Learner opens Library after a publish (here v2, which in the sample timeline is still a draft; this Banner belongs after a v2 publish) | Banner (`info`): "Version 2 of Linear equations is ready" / "It swaps in the next time you open the pack. Your progress carries over." |
| Share by link | Only when an owner allows sharing by link in Policy, and the teacher publishes with "Anyone with the link" | Toast (`role="status"`, link icon) "Link copied. Anyone who opens it gets their own copy of version 1." |

**Copy**
- Legend "Who gets it". Options (label / sub-line): "Only me" / "Only you can study it"; "Batches I choose" / "Learners get it on their devices and can study offline" (checked by default); "Anyone with the link" / "Turned off for this workspace. An owner can allow it in Policy." (disabled). When Policy › Features "Allow sharing packs by link" is on, the option is enabled and its sub-line reads "They get their own copy" (new, not on a board).
- Batch rows: "Batch 8A" / "18 learners" (checked), "Batch 8B" / "20 learners" (checked), "Batch 9A" / "22 learners".
- Field "What's in this version" with "(optional)"; placeholder "For example, Added word problems".
- Primary label repeats the verb and target: "Publish to 2 batches" (count follows the checked batches). For "Only me": "Publish for me"; for "Anyone with the link": "Publish and copy link" (new, not on a board).

**Keyboard**
- Dialog opens with focus on the checked radio of "Who gets it" ("Batches I choose" by default); focus is trapped; Escape cancels and returns focus to "Publish…".
- Arrow keys change the radio choice and skip the disabled "Anyone with the link"; Space toggles batch checkboxes; Enter on the primary publishes.

**Acceptance criteria**
- [ ] "Publish…" never opens the Ready Dialog while checks are unresolved; it opens the Blocked Dialog, whose items link to the items at fault.
- [ ] Publishing writes `versions/{v}` once; afterwards that version is read-only in every editor, and "Edit as version 2" creates `versions/{v+1}` as a draft.
- [ ] Concept and question IDs are unchanged across versions so learner progress carries over (verify: a learner's mastery on v1 shows on v2).
- [ ] The consequence line's learner count equals the sum of checked batches' members; with no batch checked the primary is disabled.
- [ ] Offline: the primary is disabled with hint "Publishing needs the internet." (new, not on a board); nothing half-publishes.
- [ ] Published card: the device count updates as learners' devices report the version; progress bar has a text equivalent.
- [ ] "Who gets it" defaults to "Batches I choose". With Policy › Features "Allow sharing packs by link" off (the default), "Anyone with the link" is a disabled radio whose reason is its sub-line (linked by `aria-describedby`), and the server refuses to create a share token.
- [ ] With sharing by link allowed, publishing to "Anyone with the link" writes a share token for this version and copies the link; the Toast is announced politely.
- [ ] The Published card has no "Copy share link" button.
- [ ] Learners get the new version in the background and it swaps in at the next session start, never mid-session.
- [ ] No AI runs in this Dialog, so no RunBadge.
- [ ] The Blocked and Ready dialogs are shadcn Dialogs (Radix), labelled by their title; `role="dialog"` and `aria-modal="true"` are set by Radix. Escape cancels and focus returns to "Publish…".
- [ ] The Published card's Progress uses the default tone (not the device tone) and has a text equivalent ("12 of 38 have it on their devices so far").
- [ ] Phone (below 600 px): a full-height Sheet, modal and named by its title, with visible Close; footer buttons sit above the bottom safe-area inset.
- [ ] Under `pointer: coarse` radio cards, batch checkboxes and buttons are at least 44 px.
- [ ] 320 px width and 200% zoom: the Dialog fits with 16 px gutters, its body scrolls, the footer stays visible, no horizontal page scroll.
- [ ] Forced colours: the checked radio card and checked batches keep visible marks (system highlight), and the Dialog edge stays visible.

### S2.7 Library

| | |
|---|---|
| Boards | `W2-Library-Teacher`, `W2-Library-Learner`, `W2-Library-Phone`, `W2-Library-States` |
| Who sees it | All roles (teacher view for Teacher/Owner; learner view for Learner; Personal workspace uses the learner view plus "Add sources") |
| Route | `/w/:wid/library` |
| Wave · priority | 2 · Must (from the feature map: Publish and offline sync); new-version Banner: Should (Pack versions and update prompts) |
| Purpose | Every pack you can open in the current workspace, with its state (draft, building, published, offline). Packs download for offline use on assignment or save. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button tooltip badge kbd dropdown-menu popover drawer sheet sonner tabs input toggle-group card alert empty skeleton progress item`. Hand-built: StatusBar and phone Dock (from S1.9), MasteryMeter, pack cover (code and offline tick). Route tabs are links styled like `tabs`. |

**Layout regions**
- Teacher desktop: Stage wide (1200 px cap). Page head "Library" with sub and "Add sources" (primary, plus icon). Toolbar row: route Tabs on the left; search field (260 px) and Grid/List segmented control on the right. Pack grid, 4 columns.
- Learner desktop: Stage wide. Page head "Library" with sub (no actions). Pack grid, 4 columns, last card is the dashed "Add your own notes" card. No update Banner on this board; after a newer version is published, the "Learner: new version" Banner from S2.6 shows above the grid.
- The pack grid follows the stage width: 4 columns at 880 px of stage width and above, 2 columns from 560 to 880 px, 1 column below 560 px (container query on the stage).
- Learner phone (offline board): phone shell with the offline status chip; h1 "Library"; offline Banner; List rows (pack icon, title, meta, compact MasteryMeter with its level digit); a pack not on the device is not a link, shows a download icon in place of the pack icon, and keeps full-contrast text (no fading).
- Teacher phone and tablet: no boards; tablet keeps the grid at 2–3 columns; phone uses the learner List layout with tags in the meta line (new, not on a board).

**Components**: Tabs, TextField (search), Card (pack cards), MasteryMeter, Banner, EmptyState, Skeleton, Progress, List, Toast, Button. Screen-specific: tag ("Draft", "Published v1", "Published v2", "Building", "Shared with me"), pack cover with pack code, offline tick, segmented view control. "Draft" and "Shared with me" are neutral tags; "Published v1" and "Published v2" are success tags with a check icon; "Building" is a primary tag.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Teacher default | Teacher opens Library | Tabs "All 7", "Drafts 2", "Published 4", "Shared with me 1"; cards (code / title / meta / tag / note): "MATH 8 · CH 4" / "Linear equations" / "12 concepts · 48 questions" / "Published v1" / "8A, 8B · v2 draft"; "MATH 8 · CH 3" / "Integers and rational numbers" / "10 concepts · 40 questions" / "Published v2" / "Batches 8A, 8B"; "MATH 8 · CH 5" / "Ratios and proportional reasoning" / "Building · Writing questions" / "Building" / "Section 3 of 7"; "MATH 9 · CH 1" / "Real numbers" / "9 concepts · 36 questions" / "Published v1" / "Batch 9A"; "MATH 8 · Remedial" / "Two-step equations: extra practice" / "3 concepts · 15 questions" / "Published v1" / "Batch 8B"; "MATH 8 · CH 6" / "Geometry: angles" / "Draft · not built" / "Draft" / "Sources added"; "SHARED" / "Fractions refresher" / "Copied from a link" / "Shared with me" / "From Maths study group". |
| Learner default | Learner opens Library | Cards: "Linear equations" MasteryMeter 2 "5 of 12 concepts secure", "Available offline", "Due Fri"; "Integers and rational numbers" MasteryMeter 3 "8 of 10 concepts secure", "Available offline"; "Two-step equations: extra practice" MasteryMeter 1, "Downloading… 60%"; dashed card "Add your own notes" / "Builds a pack in your Personal workspace." |
| New version ready | A newer version was published (not on the Library boards; drawn as the `W2-Publish-States` cell "Learner: new version") | Banner (`info`) above the grid: "Version 2 of Linear equations is ready" / "It swaps in the next time you open the pack. Your progress carries over." |
| Offline (phone) | No connection | Status chip "Offline"; Banner (`neutral`): "You're offline" / "Packs on this device work as usual."; rows: "Linear equations" / "Available offline · Due Fri" (meter digit 2); "Integers and rational numbers" / "Available offline" (meter digit 3); "Two-step equations: extra practice" / "Not on this device. Downloads when you're online." (download icon, no meter, not a link). |
| Offline (desktop card) | No connection, pack not downloaded | Card foot "Not on this device" with download icon (copy in `gen/w2.js` learner offline variant, not on a board). |
| Empty, learner | No packs assigned or added | EmptyState (library icon): "No packs yet" / "Packs your teacher assigns appear here. You can also add your own notes or open the sample chapter."; Buttons "Add your own notes" (primary, plus icon), "Open the sample chapter" (ghost). |
| Empty, teacher | No packs built yet | EmptyState (builder icon): "Build your first pack" / "Add a chapter, slides or a lecture recording. The cloud builds explanations, questions and hints once, and every learner in your batches studies from it."; Buttons "Add sources" (primary, plus icon), "Open a sample pack" (ghost). |
| Loading | First open on a device | Skeleton cards (cover block, title line, text line at 70%), `aria-hidden="true"`; status "Loading packs…" (new, not on a board) for screen readers. |
| No search results | Search or filter matches nothing | Card: "No packs match “anatomy”" / "Try another word, or clear the filters."; Button "Clear filters". |
| Moved to Trash | Teacher deletes a draft | Toast (`role="status"`, trash icon) "Geometry: angles moved to Trash" + "Undo" (ghost). |
| Downloading | Assigned pack syncing | Card: "Two-step equations: extra practice", Progress 60%, "Downloading for offline use · 60%". |

**Copy**
- Teacher head: "Library"; sub "Packs in Bright Path Coaching" (workspace name); Button "Add sources".
- Learner head: "Library"; sub "Packs from Bright Path Coaching".
- Search placeholder and name "Search packs"; view control "View" with options "Grid", "List".

**Keyboard**
- Tabs are route tabs (links in a `nav`); Tab moves through them.
- Each pack card is one link; Enter opens the pack (draft or building packs open S2.3 or S2.2; published packs open the pack home).
- Search filters as you type; Escape in the search field clears it.

**Acceptance criteria**
- [ ] Packs download for offline use when assigned or saved: manifest read, missing chunks downloaded, checksum verified, then "Available offline" shows.
- [ ] A new version downloads in the background and swaps in at the next session start; the Banner shows until the person opens the pack.
- [ ] Offline: downloaded packs open normally; packs not on the device are not links and say "Not on this device. Downloads when you're online."; the offline Banner shows on phone and desktop.
- [ ] Teacher card tags are never colour alone (icon or word in every tag).
- [ ] Draft delete is a soft delete with Undo in the Toast (10 s with an action).
- [ ] "Add sources" opens S2.1; "Add your own notes" opens S2.1 in the Personal workspace.
- [ ] Building cards update their step text live from the build job.
- [ ] Download progress is announced at 25% steps and on finish through the shared polite live region.
- [ ] No AI results on this screen, so no RunBadge.
- [ ] Phone: compact MasteryMeter shows its level digit visibly and keeps its level in the accessible name ("Mastery 2 of 4: Practising").
- [ ] No row or card is faded with opacity; "not on this device" is shown by its icon and words at full text contrast.
- [ ] The teacher's route tabs are links in a `nav` with `aria-current="page"` on the current one (not `role="tab"`).
- [ ] Draft tags are neutral (never the queued or warning tone); every tag has a word, and published tags also an icon.
- [ ] The pack grid reflows at 880 px and 560 px of stage width (container query), including when a side Panel narrows the stage.
- [ ] Under `pointer: coarse` List rows, cards, tabs and the view control are at least 44 px tall.
- [ ] 320 px width and 200% zoom: grid drops to one column; toolbar wraps with search above the tabs; no horizontal page scroll.
- [ ] Forced colours: the current route tab and the checked view option keep a visible outline; tags keep a border; download progress uses the system highlight colour.
- [ ] Reduced motion: no skeleton shimmer.

## Wave 3 · Study loop

Shared rules for every screen in this wave:

- Every AI call goes through the Kernel (`kernel.run(task)` or `kernel.stream(task)`), which returns a trace. The trace's `target` drives the RunBadge: `device` shows "On this device", `cloud` shows "Cloud" ("Switched to cloud" when `fellBack` is true), and a task waiting in the job queue shows "Will run when online". Non-AI results (multiple-choice checks, pack text, pack hints, flashcard scheduling, mastery) carry no RunBadge.
- RunBadge is only ever on a finished or queued result, and only on results produced during study. A control that will use the cloud carries a RunHint beside it before it runs: a cloud glyph and "Uses the cloud" in muted text. Pressing a RunBadge opens the TraceDrawer ("Where this ran", see S3.6).
- Routing follows system design §2.3: offline with a local model runs on the device; offline without one queues cloud work; no local model goes to the cloud fast model; workspace policy `privacy = device-only` never goes to the cloud; when the cloud allowance is used up, cloud features say so and device features keep working.
- Phones use the phone web app, and there is no on-device tutoring on a phone. A phone always follows the no-local-model rules: AI tasks run in the cloud when online and wait in the queue when offline. Phone RunBadges read "Cloud" (online) or "Will run when online" (offline), never "On this device". Non-AI work (pack text, pack hints, multiple-choice checks, cards, mastery) still works offline on a phone once the pack is downloaded. There is no Android app design yet.
- On-device output is in English only at launch. A task in any other language goes to the cloud, and its result shows "On-device answers are in English, so the cloud answered this one." next to the Cloud badge.
- StreamText reserves its height (120 px minimum) before the first word, shows a status line within 400 ms, streams with a Stop button, and announces once when done. The target for the first on-device word is 3 s on a capable device with the model warm. Until the first word arrives, the status line must never be replaced by an empty box or a bare spinner.
- Study events go to the local event log first (§3.2). Mastery, flashcard schedules and progress are derived on the device and work offline.
- Error copy follows §3.8: a failure is shown as retrying, queued, switched, or needs your attention. Never show a raw error.
- Voice: the product speaks as "we", never "I" ("We're not sure about this grade", "We read this as"). Results are impersonal.
- Offline is shown calmly in the status bar, never as a banner on study screens. Desktop and tablet: the sync chip reads "Offline" and the queue chip shows the count ("1 waiting") when anything waits. Phone: one chip with the offline icon and "1 waiting" ("Offline" when nothing waits), named "Offline, 1 waiting. Status details". Either chip opens the QueueIndicator list (`W1-Queue`).
- Pack sub-screens (Learn, Practice, Grade, Cards) carry a pack bar on desktop and tablet: a "Library" link, a "/" separator (hidden from screen readers), the pack title, the "Available offline" tick, then the pack's route tabs (Overview, Learn, Practice, Cards, Map, Listen) as a `<nav>` named "<pack title> sections". Route tabs are links; the current one has `aria-current="page"`. They never use `role="tab"`.
- Layout responds to the stage, not the viewport: the stage is a size container (`container: stage / inline-size`). Two-column `split` grids collapse to one column below 880 px of stage width; below 560 px, grids go to one column and list rows wrap (title and meta on line 1, chip and button on line 2). Media queries are kept only for the shell switch below 600 px, `pointer: coarse`, `prefers-*` and `forced-colors`.
- Touch: under `pointer: coarse` every button, tab, segmented option, MCQ option, ConceptChip and list row is at least 44 px tall and icon buttons are 44 × 44 px. RunBadge and citation chips keep their drawn size and get a 44 px hit area from a pseudo-element. Pointer-only targets are at least 24 px.
- Overlays use shadcn/ui's Radix parts everywhere: `dialog` for blocking dialogs, `popover` and `dropdown-menu` for menus and the queue and sync details, and `sheet` or `drawer` for sheets. The acceptance criteria check behaviour, not native `<dialog>` or `popover`: focus moves into the overlay and stays inside a modal one, Escape closes it and returns focus to the opener, and the app behind a modal dialog or sheet can't be reached by Tab or a screen reader.
- Live regions: the shell has one persistent polite status region (`role="status"`, `aria-live="polite"`) for sync, model and queue changes and for toasts. AI results sit in their own polite region and are announced once when finished.
- Single-key shortcuts (E in the reader, A–D on multiple-choice options, 1–4 and Space on flashcards) work only while their component has focus. They never fire while focus is in a text field, the status bar or the dock.
- Each screen's "shadcn/ui" row lists the install command (run in `apps/web`) for that screen's own parts and the hand-built components it also needs. The shell (Dock, StatusBar, QueueIndicator) comes from S1.9 and is not repeated.

### S3.1 Today

| | |
|---|---|
| Boards | `W3-Today`, `W3-Today-Tablet`, `W3-Today-Phone`, `W3-Today-Offline`, `W3-Today-States` |
| Who sees it | Learner (any workspace) |
| Route | `/w/:wid/today` |
| Wave · priority | 3 · Must (from the feature map: Adaptive daily plan) |
| Purpose | The learner's daily start: a short plan built on the device from their mastery, due cards and goal, with teacher assignments and tests underneath. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card item badge tooltip skeleton sonner`. Hand-built: MasteryMeter, plan session row (on `item`), RunBadge variants (on `badge` + `tooltip`), StreamText status line, "Why this plan?" disclosure (native `<details>`). |

**Layout regions**
- Desktop (`W3-Today`): status bar, learner dock with Today current, stage at the wide width. Stage content is a `split` grid: main column 2fr and aside 1fr, 24 px gap, top-aligned. Main column, top to bottom: page head (title "Today", subtitle date), "Today's plan" card, "From your teacher" section. Aside: progress card (Stat "Day streak", divider, pack name and MasteryMeter, "See progress" link), then the Snap & Solve promo card (interactive card link).
- Desktop offline (`W3-Today-Offline`): the same page with the status bar showing the sync chip "Offline" and the queue chip "1 waiting". No banner.
- Tablet (`W3-Today-Tablet`): same markup; the stage is narrower than 880 px, so the `split` grid collapses to one column and the aside cards follow "From your teacher". Rail dock stays. Command bar trigger narrows to 200 px.
- Phone (`W3-Today-Phone`, offline): title "Today" with subtitle "Thursday, 20 November · 9-day streak" (the streak moves into the subtitle), then the plan card without the "Why this plan?" disclosure. On a phone the plan is built in the cloud, so offline the card shows the last plan with RunBadge "Will run when online" (the new plan waits for a connection). Plan rows reflow below 560 px of stage width: lead icon, title and meta on the first line; the ConceptChip (indented to line up with the title) and the Start button (pushed to the end) on the second. Below the plan, in order: "From your teacher", the pack mastery card, the Snap & Solve card (stacked, not drawn on the board). Bottom dock with Today current. The status bar shows the offline chip "1 waiting".

**Components**: StatusBar, Dock, ModelStatus (chip), QueueIndicator, Card, List, ConceptChip (static, weak variant), Button, RunBadge, Stat, MasteryMeter, Skeleton, Toast, Tag, Link. Screen-specific: plan session row (status lead icon, title, meta, optional ConceptChip, Start button), "Why this plan?" disclosure (`<details>`).

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Plan ready (device) | Plan built by the Kernel on the device | Card heading "Today's plan", meta "About 25 minutes · 1 of 3 done", RunBadge "On this device" at the end of the heading row. Ordered list of sessions. Done session: success-tinted check lead, row marked `data-done="true"` with the title in muted text (no opacity on the row), meta "Done at 7:40 am", no button. Next session: primary "Start". Later sessions: default "Start". A weak concept's chip shows an alert icon and the visible word "Weak" after the name. |
| Building the plan | First open of the day, and after practice changes mastery | Card heading "Today's plan", status line with pulsing dots "Building today's plan on this device…" ("Asking the cloud…" on a phone or with no local model), two text skeleton lines (second 70% wide). |
| Built in the cloud | Device has no local model, or a phone; plan task ran in the cloud | Same card with RunBadge "Cloud" and meta "About 25 minutes · 3 sessions". |
| Done for today | All sessions complete | Success check icon, heading "Done for today", text "3 sessions, 26 minutes. Tomorrow's plan focuses on word problems.", button "Do a bit more: 5 cards". |
| Nothing due | No packs need work today | Heading "Nothing due today", text "You're on track for Friday's test. Practise anything from your Library if you want to." |
| Plan couldn't be built | Plan task failed after the Kernel's repair attempt | Heading "Today's plan", text "That didn't work. Your cards and practice are still in the Library.", buttons "Try again" (primary) and "Open Library" (ghost). |
| Offline (desktop, tablet) | `navigator.onLine` false or Kernel `status().online` false | No banner. Status bar: sync chip "Offline" and queue chip "1 waiting" (the count is the queue length; the queue chip is hidden when nothing waits). The plan and every Start button are unchanged. |
| Offline (phone) | Same | No banner. Status bar chip with the offline icon and "1 waiting" ("Offline" when nothing waits), named "Offline, 1 waiting. Status details". It opens the waiting-tasks sheet (`W1-Queue`). |
| Offline, no local model, no plan for today yet | Plan task would need the cloud (always the case offline on a phone) | Last built plan is shown with its original RunBadge on desktop and tablet, and with RunBadge "Will run when online" on a phone (`W3-Today-Phone`), plus the line "This is your last plan. A new one will be built when you're back online." (new, not on a board). If there is no earlier plan, the "Plan couldn't be built" card shows with the first sentence replaced by "You're offline. This will run when you're back online." |
| Cloud allowance reached, no local model | Kernel rule 7 blocks the cloud plan task | "Plan couldn't be built" card with the first sentence replaced by "Your workspace has used this month's cloud allowance." (new, not on a board); "Open Library" stays. |
| Progress just synced | Back online after studying offline; event outbox flushed | Toast (`role="status"`) with synced icon: "Your offline study is synced. Your teacher can see it now." In a workspace with no teacher the second sentence is dropped (new rule). |
| First run | No goal set and no packs | Not this board: Today shows the first-run layout from `W1-TodayEmpty`. On a phone (`W1-TodayEmpty-Phone`) it includes the card "Tutoring on this phone uses the cloud" / "Hints, explanations and grading need a connection here. Reading, cards and multiple-choice practice work offline once a pack is downloaded." |

**Copy**
- Page title "Today"; subtitle is the long date, for example "Thursday, 20 November".
- Plan sessions (sample): "Review 12 cards"; "Learn: Solving two-step equations" with meta "8 min · new concept"; "Practice: Variables on both sides" with meta "10 questions · you missed 3 of 5 yesterday".
- Weak chip label "Weak".
- Disclosure summary "Why this plan?"; body "Built on this device from what you've mastered. Variables on both sides is your weakest concept this week, and your Chapter 4 test is on Friday." When the plan ran in the cloud the first sentence reads "Built in the cloud from what you've mastered." (new, not on a board).
- Section "From your teacher". Test row: title "Chapter 4 test", meta "Friday, 21 November · 40 minutes · works offline once downloaded", success Tag "Downloaded". Assignment row: title "Two-step equations: extra practice", meta "Assigned by Riya Kapoor · due Saturday", chevron.
- Aside: Stat label "Day streak", value "9", note "Your longest this term"; pack name "Linear equations" with MasteryMeter note "5 of 12 concepts secure"; link "See progress".
- Promo card: "Stuck on homework?" / "Snap a photo of the question for hints."
- Start buttons carry the session as hidden text, for example "Start: Learn: Solving two-step equations" (new, not on a board).

**Keyboard**
- Tab order: "Skip to content" link, status bar (including the offline and queue chips), dock, page head, plan RunBadge, plan Start buttons in session order, "Why this plan?" summary, teacher rows, aside links.
- Enter or Space on "Why this plan?" toggles the disclosure.
- Enter on the offline or queue chip opens the waiting-tasks list; Escape closes it and returns focus to the chip.
- Ctrl/Cmd+K opens the command palette (global).

**Acceptance criteria**
- [ ] The plan card shows exactly one RunBadge matching the plan task's trace target; "On this device" when built on the device, "Cloud" when the device has no local model. On a phone it is never "On this device": "Cloud" online, "Will run when online" offline.
- [ ] Within 400 ms of a plan build starting, "Building today's plan on this device…" ("Asking the cloud…" on a phone or with no local model) is visible and the card keeps its height (no layout shift when sessions arrive).
- [ ] Start opens the right route: Learn session to `/w/:wid/packs/:packId/learn/:conceptId`, Practice session to `/w/:wid/packs/:packId/practice/:setId`, card review to `/w/:wid/packs/:packId/cards`.
- [ ] Only the first not-done session has a primary Start button; done sessions have no button, show "Done at <time>", carry `data-done="true"`, and have no opacity applied (meta text keeps at least 4.5:1 contrast).
- [ ] Concept chips in plan rows are static (not focusable). A weak chip shows the alert icon and the visible word "Weak", and the word is part of its accessible name (not colour alone).
- [ ] With the network off, Today renders from local data with no banner, the status bar shows the offline chip with the queue count, and every plan Start still works for pack content stored on the device.
- [ ] With the network off and no local model, no spinner runs forever: the last plan or the offline line shows.
- [ ] When the cloud allowance is reached and there is no local model, the allowance copy shows and "Open Library" works.
- [ ] "From your teacher" is hidden when the workspace has no assignments or tests for this learner (Personal workspace always hides it).
- [ ] Live regions: after reconnecting, the synced toast appears once and is announced by the shell's polite status region; queue count changes are announced through the same region; the plan result is inside a polite live region and is announced once when it finishes building.
- [ ] Reflow: at 320 px wide (and at 200% and 400% zoom on a 1280 px window) there is no horizontal page scroll. The `split` grid is one column below 880 px of stage width, and below 560 px each plan row wraps so the full title is visible (no ellipsis) and Start sits at the end of the second line.
- [ ] Under `pointer: coarse` every Start button, teacher row and link is at least 44 px tall, and the plan RunBadge has a 44 px hit area from its pseudo-element while drawing at its normal size.
- [ ] Phone: one column, bottom dock, no "Why this plan?". With the network off, the plan card shows the last plan with "Will run when online" and every Start for downloaded pack content still works. Tablet: one column, rail dock.
- [ ] Under reduced motion the dots stop pulsing and skeleton shimmer stops.

### S3.2 Onboarding: device, goal and starting point

| | |
|---|---|
| Boards | `W3-Onboard-Device`, `W3-Onboard-Goal`, `W3-Onboard-QuickCheck`, `W3-Onboard-Diagnostic`; the device step's other ModelStatus states come from S1.8 (`W1-Device`, `W1-Device-States`) |
| Who sees it | Learner, first time they open a workspace that has at least one pack, or after "Change goal" (see S3.10) |
| Route | `/w/:wid/onboarding/:step` with `device`, `goal`, `quick-check`, `start` |
| Wave · priority | 3 · Must for the device step (Device readiness and model download); Should for the quick check (Diagnostic quiz) |
| Purpose | Get the device ready for offline tutoring in the background, record what the learner is working towards, and measure a starting point so the first plan is useful. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card progress radio-group field label select popover calendar badge tooltip textarea toggle-group`. Hand-built: ModelStatus download ring (SVG), MasteryMeter, QuestionCard option states (on `card` + `radio-group`), StreamText status line, RunBadge variants. |

**Layout regions**
- All sizes use the focus layout: status bar shown, no dock. Content column centred with a 24 px top margin: 680 px max for `device` and `quick-check`, 640 px for `goal`, 720 px for `start`. Top of every step: overline "Step N of 4" and a Progress bar (25%, 50%, 75%, 100%) with `role="progressbar"` and the name "Setup progress". Then an h1 and a muted lead. Bottom of every step: a row with a secondary action on the left and the step's primary action (large, right arrow) on the right.
- Step order is fixed: 1 `device` → 2 `goal` → 3 `quick-check` → 4 `start`.
- Step 1 `device` (`W3-Onboard-Device`): h1 "Get this device ready", lead, then the ModelStatus card in its current state. On the board it is a supported device not yet set up: device icon, h2 "This device can tutor offline" and a line under it. Bottom row: "Not now" (ghost) and "Get this device ready" (primary, large). "Get this device ready" starts the download and moves to step 2; "Not now" moves to step 2 without downloading. The status bar chip reads "Set up offline tutoring". If the device is unsupported, the S1.8 "This device will use cloud tutoring" card shows and the primary action is "Continue" (new label on this step, not on a board). If the model is already ready, step 1 is skipped and the overline still counts 4 steps.
- Step 2 `goal` (`W3-Onboard-Goal`): display heading, lead text, goal radio cards (fieldset), a `split-even` row of "Exam date" and "Time on a normal day", then the inline download status (ModelStatus downloading, compact) while the download runs. The status bar chip shows the same percent. Bottom row: "Back" (ghost, left arrow) and "Continue".
- Step 3 `quick-check` (`W3-Onboard-QuickCheck`): h1 and lead, then one QuestionCard at a time in `test` mode (no hints, no feedback per question) with overline "Question n of 8" and a static ConceptChip. Up to 8 questions taken from the learner's assigned pack (or the first pack in Library), spread across its concepts. Multiple-choice is checked with no AI; short written answers are graded by the Kernel `grade` task. Bottom row: "I don't know yet" (ghost) and "Next" (primary, large). On question 8 the primary reads "See my starting point" (new, not on a board). The status bar chip keeps showing the download ("Getting ready · 31%" on the board).
- Step 4 `start` (`W3-Onboard-Diagnostic`): heading, lead text, a card per pack with its RunBadge and a row per concept (name left, MasteryMeter right), the "Your first week" card, then "Retake the quick questions" (ghost) and "Start studying" (primary, large).
- Phone: same steps, full-width column with 16 px margins, the two goal fields stack (one column below 560 px of stage width), buttons full width with the primary first. A phone has no on-device tutoring, so step 1 offers no download: it shows the S1.8 "This device will use cloud tutoring" card ("Everything works while you're online. Offline tutoring needs Chrome on a capable desktop or laptop.") with primary "Continue" (new label on this step, not on a board), and the status bar chip reads "Cloud tutoring". The goal step has no download status. Written quick-check answers are graded in the cloud. Tablet: same as desktop at its width.

**Components**: StatusBar, ModelStatus (card and chip), Progress, Radio (as selectable cards), TextField (date), Select, QuestionCard (test mode), MasteryMeter, Card, ConceptChip (static), RunBadge, Button, StreamText (status line while grading). RubricResult is not shown (grades feed the result only).

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Device: not set up | Supported device, model not downloaded | As drawn on `W3-Onboard-Device`: card "This device can tutor offline" / "You can keep going while it downloads. The cloud answers until it finishes."; "Not now" and "Get this device ready". |
| Device: unsupported | Device can't run the on-device model, or any phone | S1.8 "This device will use cloud tutoring" card with "Everything works while you're online. Offline tutoring needs Chrome on a capable desktop or laptop."; primary "Continue" (new label). |
| Device: already ready | Model ready | Step skipped; the learner lands on step 2. |
| Goal: exam selected | Default | First radio card selected (selected card style), "Exam date" field shown. |
| Goal: weekly habit selected | Learner picks "A steady weekly habit" | "Exam date" field hidden; "Time on a normal day" stays (new rule, not on a board). |
| Goal: missing date | Continue with exam selected and no date | Field error under "Exam date": "Choose the date of your exam." (new, not on a board), linked to the field with `aria-describedby`. Focus moves to the field. |
| Download running | Device step started the download | Inline: mini ring and "Getting this device ready for offline tutoring: 18%. Keep going; it continues in the background." |
| Download paused | Connection lost mid-download | Inline uses the S1.8 "Download paused" state; onboarding continues. |
| Quick check: question | Step 3 | As drawn: overline "Question 2 of 8", ConceptChip, stem, options A to D; "I don't know yet" and "Next". |
| Quick check: skipped | "I don't know yet" | The question is recorded as not known and the next one loads. |
| Quick check: grading a written answer | Next on a written question | Status line "Checking against the rubric on this device…" (or "Asking the cloud…" when the trace target is cloud) while the next question loads; the learner is not blocked. |
| Quick check: offline, no local model | Written answer can't be graded now (always the case offline on a phone) | That answer is saved and counted as unanswered for the starting point; the start step lead text adds "Written answers will be checked when you're back online." (new, not on a board). |
| Starting point ready | Step 4 | Heading "Here's where you're starting", lead "From your 8 quick questions. Grading ran on this device. This is a starting point, not a score.", pack card with RunBadge "On this device". If any grade ran in the cloud, the badge is "Cloud" and the second sentence reads "Grading ran in the cloud." (new, not on a board). |
| No questions answered | "I don't know yet" on every question | Concepts all show "Not started"; lead text "You skipped the quick questions, so everything starts at the beginning." (new, not on a board). |
| No packs in workspace | Personal workspace with nothing in Library | `quick-check` is skipped and `start` shows only "Your first week" with "Add sources" guidance from the Library spec (new rule). |

**Copy**
- Device: overline "Step 1 of 4"; h1 "Get this device ready"; lead "Hints, explanations and grading can run on this device, so they keep working offline. It's a one-time download of a few gigabytes."; card heading "This device can tutor offline"; card text "You can keep going while it downloads. The cloud answers until it finishes."; buttons "Not now", "Get this device ready".
- Goal: overline "Step 2 of 4"; heading "What are you working towards?"; lead "We'll use this to plan each day. You can change it any time in Planner."; legend "My goal"; option 1 "An exam on a date" with "For example, your first-year physiology exam"; option 2 "A steady weekly habit" with "Keep up with lectures, no fixed date"; label "Exam date" (sample value "15 January 2027"); label "Time on a normal day" (sample "30 minutes"); buttons "Back", "Continue".
- Select options for "Time on a normal day": "15 minutes", "20 minutes", "30 minutes", "45 minutes", "60 minutes" (new, not on a board; only "30 minutes" is drawn).
- Quick check: overline "Step 3 of 4"; h1 "A few quick questions"; lead "8 questions to find your starting point. It isn't a test, and skipping is fine."; sample question "Stroke volume is the difference between which two volumes?" with options "End-diastolic and end-systolic volume", "Cardiac output and heart rate", "Venous return and preload", "Atrial and ventricular volume" and ConceptChip "Stroke volume"; buttons "I don't know yet", "Next".
- Start: overline "Step 4 of 4"; pack heading (sample "Cardiac output and its regulation"); card "Your first week" with "About 30 minutes a day. Starts with preload and afterload, then mixes in review of earlier concepts until 15 January."; buttons "Retake the quick questions", "Start studying".

**Keyboard**
- Goal radios: arrow keys move the selection inside the fieldset; Tab moves to the date field, the select, then Back and Continue. Enter in a field submits Continue.
- Quick check: the options are a radiogroup labelled by the stem with a roving tabindex (Tab reaches the checked option, or the first one); arrow keys move and select; A–D choose directly only while focus is in the radiogroup; Enter activates "Next".
- Focus moves to the step's h1 on each step change, and the step change is announced ("Step 3 of 4") through the shell's polite status region.

**Acceptance criteria**
- [ ] Steps run in the order device, goal, quick-check, start; the URL step segment changes and browser Back returns to the previous step with its values kept.
- [ ] No dock renders on any onboarding step; the status bar does. Every step's progress bar has `role="progressbar"`, the right value and the name "Setup progress".
- [ ] Leaving the device step never waits for the download; "Get this device ready" starts it and moves on at once. The download continues in the background and the ModelStatus chip keeps updating on every step. Percent announcements happen at 25% steps only.
- [ ] "Not now" moves to step 2 without starting a download, and the status bar chip keeps "Set up offline tutoring".
- [ ] Choosing "A steady weekly habit" hides the exam date field; the saved goal has no date.
- [ ] Multiple-choice quick-check answers are checked with no Kernel call (no network request, no trace).
- [ ] Written quick-check answers are graded through `kernel.run` with kind `grade`; the start step's pack card shows a RunBadge matching the trace(s).
- [ ] With the network off and a ready local model (not on a phone), the quick check and the start step work fully, and the badge reads "On this device".
- [ ] Phone: step 1 shows "This device will use cloud tutoring" and "Continue" and starts no download; the status bar chip reads "Cloud tutoring"; the start step's badge is "Cloud", never "On this device".
- [ ] With a device-only workspace and no local model, written questions are left out of the quick check (only multiple-choice is asked).
- [ ] "Start studying" saves the goal and initial mastery as local events, builds the first plan, and lands on `/w/:wid/today`.
- [ ] "Retake the quick questions" returns to `quick-check` question 1 and replaces the earlier starting point.
- [ ] Mastery meters always print the level name next to the bar ("Mastery 3 of 4: Secure" as the accessible name).
- [ ] A–D select an option only while the radiogroup has focus; typing those letters anywhere else on the step does nothing.
- [ ] Reflow: at 320 px wide there is no horizontal page scroll; goal fields stack and buttons go full width. Under `pointer: coarse` options, radio cards and buttons are at least 44 px tall.

### S3.3 Pack home

| | |
|---|---|
| Boards | `W3-PackHome`, `W3-PackHome-Phone` |
| Who sees it | Learner (any workspace) with the pack in their Library |
| Route | `/w/:wid/packs/:packId` (Overview tab); tabs route to `/learn/:conceptId`, `/practice/:setId?`, `/cards`, `/map`, `/listen` |
| Wave · priority | 3 · Must (from the feature map: Publish and offline sync) |
| Purpose | One place for a pack: where the learner left off, mastery per concept with the next action, sources and due date. |
| shadcn/ui | `pnpm dlx shadcn@latest add breadcrumb button card item badge dropdown-menu progress`. Hand-built: MasteryMeter (full and compact with level digit), route-tab `<nav>` of links styled like `tabs`, "Available offline" tick. |

**Layout regions**
- Desktop: Breadcrumb ("Library" › pack title). Header row: left stack with pack code (mono), pack title (h1), and a row with the "Available offline" tick and the meta line; right side MasteryMeter with note. Route tabs below the header. Overview body is a `split` grid (2fr / 1fr): main column has the Continue card then the concept list; aside has the "Sources" card and the "Due" card.
- Tablet: same; below 880 px of stage width the aside drops below the main column.
- Phone: Breadcrumb shortened to "Library" › short pack name; pack code without the version; title at 22/30; "Available offline" tick; route tabs Overview, Learn, Practice, Cards, then a "More" button with a chevron that opens a menu with Map and Listen; Continue card with a full-width large "Continue" button; concept list where each row is a link to that concept with its full name and a compact MasteryMeter (no action buttons); bottom dock with Library current.

**Components**: Breadcrumb, Tabs (route tabs with counts), Popover (menu), MasteryMeter (full and compact), Card, List, Button, Tag-like offline tick, StatusBar, Dock.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Pack downloaded, some progress | As drawn. Continue card (a `<section>`, not a link): overline "Continue", concept title, "You stopped halfway through Learn", primary "Continue" (a link styled as a button). |
| No progress yet | Pack never opened | Continue card shows the first concept with "Start with the first concept" (new, not on a board) and primary "Start" (new). |
| More menu open (phone) | "More" | Menu with "Map" and "Listen" (item labels new; only the "More" button is drawn). |
| Not available offline | Pack chunks not fully downloaded | The offline tick is replaced by "Downloading for offline use" with a Progress bar (new, not on a board; Library spec owns the download states). |
| Offline, pack not downloaded | Network off and chunks missing | Overview shows what is cached; Learn, Practice and Cards tabs show "Download this pack when you're online to study it offline." (new, not on a board). |
| New version ready | A newer version finished downloading in the background | Swaps in at the next session start (§3.3); no banner on this screen (Library spec owns update prompts). |

**Copy**
- Pack code "PHYS 101 · CVS 2 · Version 1" (phone "PHYS 101 · CVS 2"); title "Cardiac output and its regulation"; "Available offline"; meta "From Dr Farah Ali · 9 concepts · 36 questions · 2 audio lessons"; MasteryMeter note "3 of 9 concepts secure".
- Tabs "Overview", "Learn", "Practice" with count "36", "Cards" with count "7 due", "Map", "Listen". Phone: "Overview", "Learn", "Practice", "Cards", "More".
- Concept rows (sample) with action: "Cardiac output" Review; "Stroke volume" Practise; "Preload and the Frank–Starling law" Learn; "Afterload" Learn; "Contractility" Learn; "Heart rate and the autonomic nervous system" Learn. Phone rows use the same full names.
- Action rule from the board: level 3 or 4 "Review" (opens Cards for that concept), level 2 "Practise" (opens Practice for that concept), level 0 or 1 "Learn" (opens Learn for that concept).
- "Sources": "CVS lecture 2 slides (46 slides)", "Lecture recording, 32 minutes". "Due": "Physiology exam · 15 January", "Assigned by Dr Farah Ali". The Due card is hidden when nothing is assigned.

**Keyboard**
- Route tabs are links in a `<nav>`: Tab moves between them, Enter follows one. The current tab has `aria-current="page"`.
- Phone "More": Enter or Space opens the menu (`aria-haspopup="menu"`), arrow keys move between Map and Listen, Escape closes it and returns focus to "More".
- Tab order: breadcrumb, tabs, Continue link, concept action buttons, aside.

**Acceptance criteria**
- [ ] The URL changes with each tab and Back returns to the previous tab. Route tabs are links with `aria-current="page"` on the current one; no element on the page has `role="tab"`.
- [ ] The Cards tab count equals the number of cards due now from the local FSRS schedule, and updates without a reload after a review session.
- [ ] Mastery meters and counts render from local derived state with the network off. Compact meters show the level digit beside the bar.
- [ ] Concept action buttons follow the level rule above and have accessible names that include the concept ("Learn Afterload").
- [ ] No interactive element is nested inside another (the Continue card is a section with one Continue link).
- [ ] No RunBadge appears on this screen (nothing on it is AI output).
- [ ] Phone: four tabs plus "More" fit at 390 px without a scrollbar; Map and Listen are reachable from the More menu by touch and keyboard; the menu is a shadcn `dropdown-menu` (Radix) with `role="menu"`; concept rows show full concept names.
- [ ] Reflow: at 320 px wide and at 200% zoom the header stacks (mastery meter under the title) with no horizontal page scroll; the `split` grid is one column below 880 px of stage width.
- [ ] Under `pointer: coarse` tabs, the More button, concept rows and the Continue button are at least 44 px tall.

### S3.4 Learn (reader and explain)

| | |
|---|---|
| Boards | `W3-Learn`, `W3-Learn-Dark`, `W3-Learn-Phone`, `W3-Learn-States` |
| Who sees it | Learner (any workspace) |
| Route | `/w/:wid/packs/:packId/learn/:conceptId`; Notes panel `?panel=notes`; Doubt chat `?panel=ask` (S6.2); reader options popover is local UI state (no route) |
| Wave · priority | 3 · Must (Explain variants); Should (Personal notes and highlights; Source citations: jump to the page) |
| Purpose | Read a concept's explanation from the pack and ask for a different explanation of any selection, written on the device. |
| shadcn/ui | `pnpm dlx shadcn@latest add button toggle-group tooltip popover drawer sheet scroll-area textarea field label input-group badge sonner skeleton`. Hand-built: ReaderBlock (typography, citation chips), explain bar (on `toggle-group` in a `popover`), StreamText, RunBadge variants, Panel, DictationField mic, pack bar with route tabs. |

**Layout regions**
- Desktop (`W3-Learn`): shell with side panel open (Notes). Stage uses the reader width (720 px max), left-aligned. Top to bottom: pack bar ("Library" / "Cardiac output and its regulation" / "Available offline", then route tabs with Learn current); toolbar row with the "Explanation level" segmented control on the left and two icon buttons ("Reader options", "Notes" pressed) on the right; the ReaderBlock (h1 concept title in the reading face, paragraphs, citation chips); the explain bar floats above the current selection; the explain StreamText block sits below the article; footer row with "Previous: Cardiac output" (ghost, left arrow) and "Practice this concept" (primary, right arrow).
- Dark (`W3-Learn-Dark`): the same screen in the dark theme.
- Notes panel (right, desktop beside the stage; tablet over the stage): heading "Notes on Stroke volume", close button; existing notes for this concept as inset cards (highlight in mark, note text, "Slide 13 · yesterday"); "New note" TextArea with mic; footer "Save note".
- Phone (`W3-Learn-Phone`): a back link (ghost, small, left arrow) labelled with the pack title "Cardiac output and its regulation" replaces the pack bar; then the reader at 17 px, full width. Selecting text opens the explain sheet above the dock: a modal dialog with grabber, heading "Explain", Close button "Close explanation", a segmented control "Explain it" (Simpler, Example, Step by step, Analogy; the chosen one checked) that scrolls sideways if needed, and the StreamText inside it with no border. On a phone every variant is written in the cloud: the status reads "Asking the cloud…" and the finished result carries RunBadge "Cloud" (as drawn); offline the request becomes the queued card. The level control, reader options and Notes button sit in a toolbar row under the back link (not drawn on the phone board). "Ask about this", Highlight and Note are offered in the sheet after the segmented control (not drawn on the phone board). The Notes panel opens as a Sheet.

**Components**: Tabs (route tabs in the pack bar), Segmented control, IconButton, ReaderBlock, explain bar (ReaderBlock selection state), StreamText, RunBadge, Panel, Sheet, Popover, TextArea with DictationField mic, Button, Toast, Skeleton. Source panel: S5.6. Doubt chat: S6.2.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Reading | Concept opened | Pack text at the chosen level; citation chips. No RunBadge (pack content, not generated now). |
| Loading | Pack chunk being read | ReaderBlock skeleton paragraphs. |
| Selection | Learner selects text, or presses E while focus is in the reader | Explain bar toolbar "Explain selection" with "Simpler", "Example", "Step by step", "Analogy", "Ask about this", "Highlight", "Note". |
| Preparing | Within 400 ms of choosing a variant | StreamText with overline "Analogy · end-diastolic minus end-systolic volume" (variant name · selection) and status "Thinking on this device…" (or "Asking the cloud…" when routed to the cloud). Height reserved. |
| Streaming | On-device output, about 40 characters a second | Text appends with a caret; footer "Writing on this device…" and "Stop". |
| Done | Stream finished | Full text; RunBadge "On this device" ("Cloud" on a phone, `W3-Learn-Phone`) at the end of the overline row; footer actions "Simpler", "Another analogy", "Save to notes" and "Close". The second action names the variant ("Another example", "Another analogy"; "Another step-by-step" is new, not on a board). |
| Answered by the cloud | Pack or request language is not English | Text in that language (`lang` set); footer "On-device answers are in English, so the cloud answered this one." and RunBadge "Cloud". |
| Switched to cloud | Trace `fellBack` true | RunBadge "Switched to cloud"; tooltip "This one was too long for your device, so the cloud handled it." |
| Stopped | Learner pressed Stop or Escape | Partial text kept and muted; footer stop icon "Stopped" and "Retry". |
| Failed | Kernel task failed | StreamText failed state: "That didn't work." with "Try again" (primary) and "Use the cloud" (hidden in a device-only workspace and when offline). |
| Ask about this | "Ask about this" in the explain bar | Doubt chat panel (S6.2) opens at `?panel=ask` beside the reader (over the stage on tablet, Sheet on phone) with the selected passage as the question's context. Its states and copy are specified in S6.2. |
| Offline, needs the cloud | Request that needs the cloud with no network (board example: diagram of a paragraph) | Card: "Diagram of this paragraph", RunBadge "Will run when online", "You're offline. This will run when you're back online.", "Cancel". The status bar queue chip counts it. |
| Offline, no local model | Variant chosen with no network and no model (always the case offline on a phone) | Same queued card titled with the variant name, for example "Analogy" (new title, card from the board). |
| Allowance reached, no local model | Kernel rule 7 | In place of the stream: "Your workspace has used this month's cloud allowance." plus "The explanations in this pack still work." (second sentence new, not on a board). Level control stays usable. |
| Device-only workspace, no local model | Policy forces device and nothing can run (always the case on a phone) | Variant buttons in the explain bar are disabled with the tooltip "Your workspace keeps this on your device, and this device can't write explanations yet." (new, not on a board); Highlight and Note stay enabled. |
| Reader options | "Reader options" button | Popover: "Font" segmented ("Serif", "Sans"); "Text size" with "Smaller" and "Larger" outline icon buttons around the size number (sample "17"); "Line spacing" segmented ("Normal", "Relaxed", "Loose"); "Theme" segmented ("System", "Light", "Dark", "High contrast"). |
| Highlight saved | "Highlight" in the explain bar | Selection gets the mark background; Toast "Highlighted and saved to Notes" with "Undo". |
| Note from selection | "Note" in the explain bar | Notes panel opens (Sheet on phone) with the selection quoted at the top of "New note" and focus in the text area. |
| Source citation | Learner opens a slide or page chip | Opens the source panel specified in S5.6 (board cell shows heading "Slide 12", "Close source", the quoted extract, and "CVS lecture 2 slides · the original file is on your teacher's device, so only the extracted text is shown."). |

**Copy**
- Pack bar: "Library", pack title, "Available offline"; tabs "Overview", "Learn", "Practice", "Cards", "Map", "Listen".
- Reader title (h1) is the concept name, sample "Stroke volume".
- Level control label "Explanation level"; options "Simple", "Standard", "Deep" (pack variants, switch instantly, no AI).
- Icon buttons "Reader options", "Notes"; panel close "Close notes".
- Explain bar: "Simpler", "Example", "Step by step", "Analogy", "Ask about this", "Highlight", "Note".
- Phone sheet: heading "Explain"; close "Close explanation"; segmented label "Explain it".
- Line spacing values: Normal 1.65, Relaxed 1.9, Loose 2.2 line height (new values, not on a board).
- Citation chip text is the source label ("Slide 12"); accessible name "Source: lecture slides, slide 12".
- Notes panel: "Notes on <concept>"; field label "New note"; placeholder "Type, or hold Ctrl+Space to speak"; mic "Dictate"; button "Save note".
- Footer buttons "Previous: <previous concept>" and "Practice this concept".
- Phone back link: the pack title, sample "Cardiac output and its regulation".
- Board intro rule: "Selecting text or pressing E opens the explain bar. Variants come from the pack first (simple, standard, deep); on-demand variants stream on the device and fall back to the cloud."

**Keyboard**
- Shift+arrow keys select text in the reader; E (only while focus is in the reader) or the toolbar's "Explain selection" opens the explain bar and moves focus into it; arrows move along the bar; Enter chooses.
- Escape stops a stream that is running; a second Escape closes the explain bar and returns focus to the selection.
- Segmented controls: arrows change the choice.
- Reader options: Escape closes the popover and returns focus to "Reader options".
- Notes and Doubt chat panels: Escape closes and returns focus to the opener ("Notes" button or the selection); holding Ctrl+Space in the note text area dictates.
- Phone explain sheet: focus moves to the heading "Explain" on open; Tab stays inside the sheet; Escape or "Close explanation" closes it and returns focus to the selection.
- Citation chips are links: Enter opens the source panel; closing it returns focus to the chip.

**Acceptance criteria**
- [ ] The reader title is the page's only h1; the pack bar renders "Library", the pack title and "Available offline", and its "Learn" link has `aria-current="page"` (no `role="tab"`).
- [ ] Switching Simple/Standard/Deep changes the text with no Kernel call and no RunBadge.
- [ ] Choosing Simpler, Example, Step by step or Analogy calls `kernel.stream` with kind `explain` and the selection as input; the status line appears within 400 ms; the block's height (at least 120 px) is reserved before the first word.
- [ ] Every finished variant shows a RunBadge matching its trace; a cloud answer for an unsupported language also shows the language sentence; a fell-back answer shows "Switched to cloud".
- [ ] Live region: the stream container is `aria-live="polite"` with `aria-busy="true"` while streaming and is announced once when done, not per word.
- [ ] Stop is reachable by Tab; Escape also stops; partial text is kept with "Stopped" and "Retry".
- [ ] "Ask about this" opens `?panel=ask` with the selection as context, moves focus into the panel, and Back or Escape closes it with focus returned.
- [ ] With the network off and a ready local model (not on a phone), all four variants work and badge "On this device".
- [ ] With the network off and no local model, a variant request becomes a queued card with "Will run when online" and a matching QueueIndicator entry; "Cancel" removes it.
- [ ] Phone: no variant ever shows "On this device". Online the result badge is "Cloud"; offline the request is the queued card with "Will run when online".
- [ ] Highlight saves a note locally (works offline), shows the toast, and "Undo" removes it.
- [ ] "Save to notes" stores the variant text with its RunBadge target so Notes can show where it ran.
- [ ] Reader options change font, size (16 to 22 px), line spacing (Normal, Relaxed, Loose) and theme immediately and persist (same settings as `/settings/reader`).
- [ ] `W3-Learn-Dark`: in the dark theme, reader text, muted text, citation chips and RunBadges keep at least 4.5:1 contrast and focus rings stay visible on the explain bar.
- [ ] E opens the explain bar only while focus is in the reader; typing "e" in the note text area or anywhere else never opens it.
- [ ] Notes panel and source panel move focus into the panel on open and back to the opener on close; on phone both are Sheets.
- [ ] Phone: the explain sheet is a modal dialog named "Explain" with a visible "Close explanation" button; the app behind it can't be reached by Tab or a screen reader; it also closes by swipe, the grabber and Escape; the variant choice is a radiogroup "Explain it" with `aria-checked`. The back link returns to the pack home.
- [ ] Under `pointer: coarse` sheet buttons, segmented options and icon buttons are at least 44 px, and citation chips and RunBadges get a 44 px hit area from a pseudo-element while drawing at their normal size.
- [ ] Reflow: the reader column stays at most 68 characters wide on desktop; at 320 px wide and at 200% zoom the text reflows with no horizontal page scroll, and the pack bar wraps (its tabs scroll inside their own row).
- [ ] Under reduced motion the streaming caret stops blinking and the panel slides become fades.

### S3.5 Practice: question and hints

| | |
|---|---|
| Boards | `W3-Practice`, `W3-Practice-Phone` |
| Who sees it | Learner (any workspace) |
| Route | `/w/:wid/packs/:packId/practice/:setId?`; hints panel `?panel=hints` |
| Wave · priority | 3 · Must (from the feature map: Practice with rubric grading) |
| Purpose | Answer one question at a time, with the pack's hint ladder one step at a time and an explanation after every answer. |
| shadcn/ui | `pnpm dlx shadcn@latest add card radio-group field button progress badge sheet drawer scroll-area kbd`. Hand-built: QuestionCard option states (on `card` + `radio-group`), HintLadder, Panel, pack bar with route tabs. |

**Layout regions**
- Desktop: shell with the Hints side panel open. Stage 760 px max: pack bar ("Library" / "Linear equations" / "Available offline", route tabs with Practice current); row with h1 "Practice: <set or concept>" and the position "3 of 10" (tabular); Progress bar (share of questions answered, default tone); QuestionCard.
- Hints panel (right; over the stage on tablet; Sheet on phone): heading "Hints", close button, intro text, HintLadder (pack hints), footnote.
- Phone (`W3-Practice-Phone`, answered state): row with the set name (strong) and "3 of 10"; Progress; QuestionCard with 16 px padding; "Show a hint" opens the Hints Sheet. A back link (ghost, small, left arrow) labelled with the pack title, sample "Linear equations", replaces the pack bar.

**Components**: Tabs (route tabs in the pack bar), Progress, QuestionCard (practice mode), ConceptChip (static), HintLadder (pack hints, no RunBadge), Panel, Sheet, Button, Link-style button, IconButton.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Unanswered | Question shown | Overline "Question 3 of 10", static ConceptChip, stem in the reading face, options A to D (a radiogroup labelled by the stem), footer link "Show a hint" and primary "Check" with key hint "Enter". Check is enabled. |
| Selected | Option chosen | Primary edge and filled key on the chosen option; it has `aria-checked="true"` and `tabindex="0"`, the others `tabindex="-1"`. |
| Check with no answer | Check pressed with nothing chosen | Field error "Choose an answer first." under the options, linked to the radiogroup with `aria-describedby` and announced (QuestionCard component card). Focus moves to the first option. |
| Correct | Check, right answer | Chosen option in success with tick and "Correct"; "Why:" explanation; "Next question". |
| Wrong | Check, wrong answer | Chosen option danger with cross and "Your answer"; correct option success with tick and "Correct answer"; all options locked with `aria-disabled="true"`; "Why:" explanation; footer "Added to your cards" (cards icon) and "Next question". |
| Hints: none revealed | Panel opened | Hint 1 locked row with "Show hint 1" (new label, following the ladder pattern). |
| Hints: one revealed | "Show hint 1" | Hint 1 text; Hint 2 locked with "Show hint 2"; Hint 3 locked with no button. |
| Hints: all revealed | Third hint shown | Three hints; no worked-solution row in pack practice (the "Why:" explanation after Check covers it). |
| Offline | Any | Unchanged: multiple-choice checks and pack hints need no network. |
| Set finished | Last question answered | Not on a board. Card "Set done" with "<n> of <total> right first time" and "Back to the pack" / "Practise again" (new, not on a board). |

**Copy**
- Pack bar: "Library", "Linear equations", "Available offline"; route tabs as in S3.4.
- Sample stem "Solve for x: 5x − 4 = 2x + 5"; options "x = 1/3", "x = 3", "x = −3", "x = 9".
- Field error "Choose an answer first."
- Wrong explanation: "Why: subtract 2x from both sides to get 3x − 4 = 5, add 4 to get 3x = 9, then divide by 3. Choice A divides before collecting the x terms."
- Hints panel: heading "Hints"; close "Close hints"; intro "Hints come from your teacher's pack. Each one takes you one step closer without giving the answer."; "Hint 1" text "Get all the x terms on one side first. What could you subtract from both sides?"; locked rows "Hint 2" with "Show hint 2", "Hint 3"; footnote "Using hints is fine. It just means this question counts a little less toward mastery."
- Result announcement: "Wrong. The answer is B, x = 3." / "Correct."

**Keyboard**
- Options are a radiogroup with a roving tabindex: Tab reaches the checked option (or the first one when none is checked); arrow keys move and select; A, B, C, D choose directly only while focus is in the radiogroup; Enter checks; after checking, Enter activates "Next question".
- "Show a hint" opens the panel and moves focus to the first locked hint button; revealing a hint moves focus to the new hint text.
- Escape closes the Hints panel and returns focus to "Show a hint".

**Acceptance criteria**
- [ ] Multiple-choice is checked locally with no Kernel call and no RunBadge; the result appears in under 100 ms.
- [ ] The options are reachable by keyboard: one option has `tabindex="0"`, the radiogroup is named by the stem (`aria-labelledby`), focused options show a visible focus ring, and answered options carry `aria-disabled="true"`.
- [ ] A–D select an option only while the radiogroup has focus; they do nothing when focus is in the hints panel, the status bar or the dock.
- [ ] Check is never disabled; pressing it with no answer shows "Choose an answer first." linked to the radiogroup and announced.
- [ ] Pack hints show no RunBadge; they are pack text, not AI output.
- [ ] Hints reveal one at a time, at most 3, and never contain the final answer (verified against pack fixtures).
- [ ] Each hint revealed before the question is settled is written as a local study event and lowers that question's mastery credit. A hint asked for after the answer is graded ("Hint for my answer" under the marks) is a study aid: the answer is already written, so it is not an event.
- [ ] A wrong answer creates a flashcard locally and shows "Added to your cards".
- [ ] Live region: the result is announced once in a polite live region, including the correct option letter and text.
- [ ] Status is shown with icon and word, never colour alone.
- [ ] The pack bar's "Practice" link has `aria-current="page"`; no element has `role="tab"`.
- [ ] With the network off, the whole set works and events sync later.
- [ ] Phone: hints open as a Sheet and the app behind it can't be reached by Tab or a screen reader; focus returns to "Show a hint" when it closes. Under `pointer: coarse` options and buttons are at least 44 px tall.
- [ ] Reflow: at 320 px wide stems and options wrap, maths stays as text (KaTeX MathML), no horizontal page scroll.

### S3.6 Practice: written answer graded

| | |
|---|---|
| Boards | `W3-Grade`, `W3-Grade-States`, `W3-Trace` (learner TraceDrawer), `W3-Trace-Admin` (admin TraceDrawer) |
| Who sees it | Learner (any workspace); the admin TraceDrawer rows are seen by owners and admins |
| Route | `/w/:wid/packs/:packId/practice/:setId?` (same route as S3.5; the question type changes the card); TraceDrawer `?trace=:traceId` (new; overlay parameter so Back closes it) |
| Wave · priority | 3 · Must (Practice with rubric grading); Should (Low-confidence cloud regrade) |
| Purpose | Grade a written answer against the pack's rubric, on the device when it can, and say why for every point and where it ran. |
| shadcn/ui | `pnpm dlx shadcn@latest add card field textarea toggle-group item alert badge tooltip button sonner sheet drawer`. Hand-built: StreamText status line, RunBadge variants (on `badge` + `tooltip`), RubricResult criteria rows (on `card` + `item` + `alert`), TraceDrawer content (`<dl>` in `sheet` / `drawer`), DictationField and InkCanvas (wave 5), pack bar with route tabs. |

**Layout regions**
- Desktop: stage 760 px max. Pack bar ("Library" / "Cardiac output and its regulation" / "Available offline", route tabs with Practice current); row with h1 "Practice: Cardiac output" and "5 of 8"; Progress bar as in S3.5 (not drawn on this board); QuestionCard with overline "Question 5 of 8 · written answer", static ConceptChip, stem, and after Check the submitted answer in an inset card in the reading face; RubricResult below; footer row with the cards note on the left and "Next question" on the right.
- Before Check (QuestionCard component card): "Your answer" label, "Answer with" segmented ("Type", "Write", "Speak"), TextArea, "Check".
- TraceDrawer (`W3-Trace`): opened from the rubric's RunBadge (which shows `aria-expanded="true"` while open). Desktop: a right side panel beside the stage; tablet: over the stage; phone: a Sheet. Heading "Where this ran", close button "Close", then a definition list.
- Admin view (`W3-Trace-Admin`): the same drawer with the model, mode, estimated tokens and estimated cost rows.
- Phone: same order, full width; RubricResult criteria stack; buttons full width. A phone grades written answers in the cloud: "Checking (cloud)" then "Graded in the cloud". Offline the answer becomes the queued "Grade" card. The "Not sure" and "Cloud check queued" states never appear on a phone. On desktop and tablet, practice grading stays on the device as described here; test marking is in the tests spec.

**Components**: Tabs (route tabs in the pack bar), QuestionCard (written), DictationField / InkCanvas via the "Answer with" switcher (wave 5 specs), StreamText status line, RubricResult, RunBadge (md), TraceDrawer, Button, Tag, Toast.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Checking (device) | Check on a written answer | Answer locks; status line with dots "Checking against the rubric on this device…". |
| Checking (cloud) | No local model, or a phone | Status line "Asking the cloud…" (design-system copy table). |
| Graded on device | Kernel trace target device | Overline "Your answer"; score heading "3" "out of 4"; RunBadge "On this device" (md); criteria list with status icon, text, reason and points. The whole result is a polite live region (`role="status"`). |
| Graded in the cloud | Device has no local model, or a phone | Same with RunBadge "Cloud". |
| Switched to cloud | Answer too long for the device (trace `fellBack` true) | Same with RunBadge "Switched to cloud" (md), accessible name "Switched to cloud. Too long for this device. Show details"; tooltip "This one was too long for your device, so the cloud handled it." |
| Not sure | Device reports low confidence | Caution row: "We're not sure about this grade. Check it with the cloud, or send it to your teacher." with "Check with the cloud" (cloud icon) and "Send to my teacher" (ghost). |
| Cloud check queued | Low confidence while offline, after "Check with the cloud" | Caution row shows RunBadge "Will run when online" and "The cloud check will run when you're back online." |
| Cloud check done | Regrade returns | The rubric is replaced by the cloud grade with RunBadge "Cloud"; announced (new: no board for this). |
| Sent to teacher | "Send to my teacher" | Toast "Sent to your teacher" (new, not on a board); Tag "Waiting for your teacher" on the result. |
| Couldn't grade | Output failed validation after one repair try | "Couldn't grade this one. Try again, or send it to your teacher." with "Try again" (primary) and "Send to my teacher" (ghost). |
| Device-only workspace | Policy keeps answers on the device and there is no local model | "Your workspace keeps answers on your device, and this device can't grade written answers. Your answer is saved for your teacher to mark." with warning Tag "Waiting for your teacher". |
| Device-only workspace, low confidence | Policy device-only, device graded with low confidence | Caution row with only "Send to my teacher"; first sentence "We're not sure about this grade." plus "Send it to your teacher to check." (second sentence new, not on a board). |
| Device-only workspace, answer too long | Policy device-only and the answer exceeds the device's limit | No switch to the cloud; the device-only message above shows (new rule, not on a board). |
| Offline, no local model | Not device-only; grade needs the cloud (always the case offline on a phone) | Queued card: "Grade", RunBadge "Will run when online", "You're offline. This will run when you're back online.", "Cancel" (StreamText queued pattern; new title). |
| Allowance reached | "Check with the cloud" or cloud grading while over the limit | "Check with the cloud" is removed; line "Your workspace has used this month's cloud allowance." (copy table); "Send to my teacher" stays. With no local model the answer is saved for the teacher as in the device-only state. |
| Where this ran: learner | RunBadge pressed (`W3-Trace`) | Drawer "Where this ran": "Ran on" with the RunBadge; "Why" "A short answer to grade, and this device's model is ready."; "First words after" "2.9 s"; "Finished after" "6.4 s"; "Your answer" "Stayed on this device"; footnote "Sample values." When the grade ran in the cloud, "Your answer" reads "Sent to the cloud to grade" (new, not on a board). |
| Where this ran: admin | Owner or admin presses a RunBadge (`W3-Trace-Admin`) | The learner rows plus "Model" (mono, sample "gemini-3.5-flash-lite"), "Mode" "Prefer on device", "Tokens (est.)" "7,420 in · 610 out", "Cloud cost (est.)" "[est.] from the cost model". Board sample is a fell-back grade: "Ran on" "Switched to cloud", "Why" "The answer was longer than this device can take, so it moved to the cloud." |

**Copy**
- Pack bar: "Library", "Cardiac output and its regulation", "Available offline"; route tabs as in S3.4.
- Sample stem "A resting adult's heart rate rises from 70 to 100 beats per minute while stroke volume stays at 70 mL. Explain what happens to cardiac output and why."
- Sample criteria: "States that cardiac output = heart rate × stroke volume" / "Met. You wrote CO = HR × SV." / "1/1"; "Says cardiac output rises" / "Met." / "1/1"; "Gives the new value, 7 L/min" / "Met. 100 × 70 mL = 7,000 mL a minute." / "1/1"; "Notes the limit: very high heart rates cut filling time" / "Missed. At high rates the ventricle has less time to fill, so stroke volume can fall." / "0/1".
- Status words for criteria: "Met", "Partly met", "Missed".
- Footer note "Added the missed point to your cards."; button "Next question".
- TraceDrawer: heading "Where this ran"; close "Close"; row labels "Ran on", "Why", "First words after", "Finished after", "Your answer", and for admins "Model", "Mode", "Tokens (est.)", "Cloud cost (est.)". Admin board caption: "Owners and admins also see the model, mode, estimated tokens and estimated cost."
- Board intro: "Multiple choice is checked instantly with no AI. Written answers are graded against the pack's rubric, on the device when it's ready. Every grade says why and where it ran."

**Keyboard**
- Ctrl+Enter in the answer field checks (Enter adds a new line) (new, not on a board); "Check" is also reachable by Tab.
- After grading, focus moves to the score heading; Tab reaches the RunBadge, the caution buttons, then "Next question".
- RunBadge: Enter or Space opens the TraceDrawer and moves focus to its heading; Escape or "Close" closes it and returns focus to the badge.

**Acceptance criteria**
- [ ] Check calls `kernel.run` with kind `grade`, the answer and the pack rubric; the status line shows within 400 ms.
- [ ] Every grade shows exactly one RunBadge matching the trace: "On this device", "Cloud", or "Switched to cloud" with the reason "Too long for this device" in its accessible name when `fellBack` is true.
- [ ] Every criterion shows a status word and a reason; no score is shown without reasons.
- [ ] Low confidence adds the caution row with "We're not sure about this grade…"; "Check with the cloud" sends a cloud `grade` task and the new result replaces the old one with a Cloud badge.
- [ ] Offline low confidence queues the cloud check and shows the queued badge and line; the QueueIndicator shows the job by name.
- [ ] In a device-only workspace no grading request is ever sent to the cloud (verify no cloud call in the trace log), "Check with the cloud" never renders, and an over-long answer is never switched to the cloud.
- [ ] Output that fails validation is repaired once, then shows "Couldn't grade this one…" with no raw error.
- [ ] Missed criteria create flashcards locally and the footer note says so.
- [ ] Live region: the rubric is a polite live region (`role="status"`, `aria-live="polite"`) and is announced once, including the score; the RunBadge inside it is announced with the result.
- [ ] TraceDrawer: pressing the RunBadge sets `aria-expanded="true"` on it and opens "Where this ran" (panel on desktop, Sheet on phone with the app behind it out of reach of Tab and screen readers); learners see Ran on, Why, First words after, Finished after and Your answer; owners and admins also see Model, Mode, Tokens (est.) and Cloud cost (est.); every cost says "est."; Escape returns focus to the badge.
- [ ] Phone: every grade's badge is "Cloud", never "On this device" or "Switched to cloud"; offline the answer is the queued "Grade" card with "Will run when online" and a QueueIndicator entry.
- [ ] A typed answer is always available; Write and Speak are alternatives, never the only way.
- [ ] With the cloud allowance reached, device grading still works and the cloud button is not offered.
- [ ] Under `pointer: coarse` buttons are at least 44 px tall and the RunBadge has a 44 px hit area from its pseudo-element.
- [ ] Reflow: at 320 px wide there is no horizontal page scroll; criteria and the caution buttons wrap.

### S3.7 Cards

| | |
|---|---|
| Boards | `W3-Cards`, `W3-Cards-Phone`, `W3-Cards-States` |
| Who sees it | Learner (any workspace) |
| Route | `/w/:wid/packs/:packId/cards` |
| Wave · priority | 3 · Must (from the feature map: Flashcards and spaced repetition) |
| Purpose | Review due flashcards with spaced repetition (FSRS), entirely on the device with no AI and no network. |
| shadcn/ui | `pnpm dlx shadcn@latest add card button progress kbd empty sonner`. Hand-built: FlashCard (flip, rating row with intervals), pack bar with route tabs. |

**Layout regions**
- Desktop: stage 680 px max, centred. Pack bar ("Library" / "Cardiac output and its regulation" / "Available offline", route tabs with Cards current); row with h1 "Cards" and "4 of 12 due"; Progress bar in the default (primary) tone, not the device tone; FlashCard; rating row (four buttons) when the back is showing; footnote centred. The desktop board draws the back; the front uses the same layout as the phone (card section plus "Show answer" button).
- Phone: row with "Cards" (strong) and "4 of 12"; Progress; FlashCard at least 420 px tall; full-width large "Show answer" button with key hint "Space" while the front shows; the rating row replaces it on the back. A back link (ghost, small, left arrow) labelled with the pack title, sample "Cardiac output and its regulation", replaces the pack bar.

**Components**: Tabs (route tabs in the pack bar), Progress, FlashCard, Button (rating buttons with interval and key), EmptyState, Toast, Card.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Front | Card shown | The card is a `<section>` labelled by its question: side label "Cardiac physiology · Card 4 of 12"; question as an h2 in the display face; hint "Show the answer with the button or Space"; below it a real button "Show answer" with key hint "Space". |
| Back | Space or "Show answer" | Side label "Answer · from slide 14"; answer in the reading face; rating row "Again" "under a minute · key 1", "Hard" "10 minutes · key 2", "Good" "3 days · key 3", "Easy" "8 days · key 4". |
| Rated | After a rating | Next card slides in; Toast "Next review in 3 days" (interval of the chosen rating). |
| Session done | Last due card rated | Success icon, heading "12 cards reviewed", text "Next cards are due tomorrow (5). Hardest today: afterload.", button "Back to Today". |
| Nothing due | Cards tab with no due cards | EmptyState: heading "No cards due", text "A wrong answer in practice becomes a card automatically." Then, when a later card exists, " Next review in …". Ghost button "Review anyway". |

**Copy**
- Pack bar: "Library", "Cardiac output and its regulation", "Available offline"; route tabs as in S3.4.
- Footnote "Cards work with no internet. A wrong answer in practice becomes a card automatically."
- Button "Show answer"; front hint "Show the answer with the button or Space".
- Board intro: "Spaced repetition runs entirely on the device: no AI, no network."
- Interval labels on rating buttons come from the FSRS schedule for that card; the drawn values are sample data.

**Keyboard**
- "Show answer" is a normal button (Tab, Enter or Space). Space flips the card only while focus is inside the card session (the card, "Show answer" or the rating row).
- 1, 2, 3, 4 rate Again, Hard, Good, Easy only while the back is showing and focus is inside the card session.
- On flip, focus moves to the answer text so it is read, then Tab reaches Again, Hard, Good, Easy (new, not on a board). After a rating, focus moves to the next card's "Show answer".

**Acceptance criteria**
- [ ] No Kernel call and no network request happens during a review session; no RunBadge renders.
- [ ] The front is a `<section>` with the question in an h2 that a screen reader reads; the card itself has no `role="button"` or `aria-label`, and "Show answer" is a real `<button>`.
- [ ] Each rating writes a local study event and the next interval matches the FSRS output shown on the button.
- [ ] Both sides are in the DOM; the hidden side is `inert`.
- [ ] Space and 1–4 act only while focus is in the card session; pressing them with focus in the status bar, dock or pack bar does nothing.
- [ ] Live region: the rating toast is announced through the shell's polite status region.
- [ ] The progress bar uses the default (primary) tone, not the on-device tone.
- [ ] The flip takes 320 ms; under reduced motion it is a fade.
- [ ] "Review anyway" starts a session of not-yet-due cards for this pack.
- [ ] "Back to Today" goes to `/w/:wid/today`, and Today's plan marks the card session done.
- [ ] With the network off the session works and events sync later.
- [ ] Under `pointer: coarse` "Show answer" and the rating buttons are at least 44 px tall.
- [ ] Reflow: at 320 px wide there is no horizontal page scroll; below 560 px of stage width the rating row is two columns.

### S3.8 Snap & Solve

| | |
|---|---|
| Boards | `W3-Snap-Capture`, `W3-Snap`, `W3-Snap-Solution`, `W3-Snap-Phone`, `W3-Snap-States` |
| Who sees it | Learner (any workspace) |
| Route | `/w/:wid/snap` (capture), `/w/:wid/snap/:snapId` (reading, hints, solution) |
| Wave · priority | 3 · Must (Snap & Solve hint ladder; Worked solution with verification) |
| Purpose | Photograph or type a homework question and get hints written on the device (in the cloud on a phone); the full worked solution uses the cloud only when the learner asks, and is checked by running the calculation. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card badge tooltip alert field input label item sonner`. Hand-built: camera view, UploadDropzone (on `card` + file `input` + `item` + `progress`), HintLadder, StreamText, RunBadge variants, RunHint. |

**Layout regions**
- Capture, phone (`W3-Snap-Capture`): full-screen dark camera view, no dock or status bar. Top row: "Close" icon button, instruction "Fit the question inside the frame", torch icon button "Turn on the light". Camera preview with a frame guide. Bottom row: "Photos" (ghost, image icon) to pick an image, the round shutter "Take photo" (72 px), "Type" (ghost, keyboard icon) to type the question.
- Capture, desktop and tablet: not drawn. The stage shows an UploadDropzone for an image with "Take photo" (when a camera exists) and "Type the question" (new layout, not on a board).
- Hints, desktop (`W3-Snap`): page head "Snap & Solve" with lead text and "New photo" (camera icon). Two columns (`grid-2`, one column below 560 px of stage width): left has the photo card and the "We read this as" card (overline, recognised question in the reading face, ConceptChip and pack name, RunBadge, and the "edit the question" link); right has a header row with h2 "Hints" and one RunBadge for the ladder at its end ("Writing on this device…" status in its place while a hint streams), then the HintLadder.
- Worked solution, desktop (`W3-Snap-Solution`): the right column is replaced by a card: "Worked solution" heading with RunBadge "Cloud" (md), ordered steps in the reading face, success Tag for the code check, two buttons, footnote.
- Phone (`W3-Snap-Phone`, offline): reading the photo and writing hints use the cloud on a phone, so offline the photo is queued. h1 "Snap & Solve", the photo, then a card with "Hints for this photo" and RunBadge "Will run when online", the text "You're offline. Reading the photo and writing hints use the cloud on this phone, so they'll run when you're back online." and "Cancel" (ghost, small). Under the card, the note "On a computer with offline tutoring set up, hints work offline." The status bar shows the offline chip "1 waiting".
- Phone, online (not drawn): the desktop hints layout in one column. The read card and the Hints header carry RunBadge "Cloud", and the status lines read "Asking the cloud…".

**Components**: Camera view (screen-specific), UploadDropzone, Card, ConceptChip, RunBadge, RunHint, HintLadder (device-written, one RunBadge on the Hints header), StreamText (status lines), Button, Tag, Banner, caution row (from RubricResult), QueueIndicator, Toast.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Reading the photo | After capture | Status "Reading the question on this device…" ("Asking the cloud…" with no local model or on a phone). |
| Read | Kernel returns the question | "We read this as" card with the question, ConceptChip, pack name and RunBadge. |
| Couldn't read it | Photo unreadable | "We couldn't read that photo clearly. Try again with the question flat and well lit, or type it." with "Take another photo" (camera icon) and "Type the question" (ghost, keyboard icon). |
| No matching concept | Question isn't in any pack | "This doesn't match a concept in your packs. Hints still work, but it won't count toward your progress." with primary "Show hint 1". |
| Writing a hint | "Show hint n" | The Hints header shows "Writing on this device…" in place of its RunBadge; the hint row streams with a caret; the next locked row is hidden while it streams. |
| Hint written | Stream done | Hint text under "Hint n" with no badge of its own; the Hints header shows one RunBadge ("On this device") for the ladder. When offline, its accessible name includes the reason: "On this device. Offline. Show details" (new, not on a board). A hint whose trace target differs from the header (for example one that switched to the cloud) carries its own RunBadge after "Hint n" (new rule, not on a board). |
| End of ladder | Always last row | Flag icon, "Hints stop before the answer. If you're still stuck, see the full worked solution.", button "Show worked solution" with the RunHint "Uses the cloud" (cloud glyph) beside it. No RunBadge before it runs. |
| Checking the answer | "Show worked solution" | "Asking the cloud for a worked solution, then checking it by running the calculation…" |
| Worked solution | Cloud returns and the code check agrees | Steps, RunBadge "Cloud", success Tag "Answer checked by running the calculation", "Add to my cards" (cards icon), "Try a similar question" (ghost), footnote. |
| Couldn't confirm | Code check disagrees | Caution row "The worked answer and the calculation don't agree, so treat this solution with care and check it with your teacher." shown above the steps; no success Tag. |
| Worked solution queued | "Show worked solution" while offline | End row shows RunBadge "Will run when online", "Worked solution will run when you're back online." and "Cancel"; the status bar chip counts it and the QueueIndicator lists it. When it finishes: Toast "Worked solution is ready" with "Open" (QueueIndicator copy). |
| Cloud allowance reached | Worked solution while over the limit | Warning Banner "Worked solutions are paused until 1 December" / "Your workspace has used this month's cloud allowance. Hints on this device still work. Ask your teacher if you need a worked solution sooner." The sentence "Hints on this device still work." shows only when the local model is ready, so never on a phone (new rule, from the copy review). |
| No local model | Device can't run image input, or a phone | Reading and hints run in the cloud; the read card and the Hints header show RunBadge "Cloud"; lead text unchanged. |
| Offline (phone) | Photo taken or question typed on a phone with no network (`W3-Snap-Phone`) | Card "Hints for this photo" with RunBadge "Will run when online", "You're offline. Reading the photo and writing hints use the cloud on this phone, so they'll run when you're back online." and "Cancel". Note under the card: "On a computer with offline tutoring set up, hints work offline." The status bar chip counts it and the QueueIndicator lists it. |
| Offline, no local model | Desktop or tablet with nothing that can run now | Queued card "Reading your photo" with RunBadge "Will run when online" and "You're offline. This will run when you're back online." (new title, card from the StreamText queued pattern). |
| Device-only workspace | Policy device-only | End row text "Hints stop before the answer." only; no worked-solution button and no RunHint, plus "Your workspace keeps this on your device, so worked solutions are off." (new, not on a board). With no local model (always the case on a phone): "Your workspace keeps this on your device, and this device can't read photos yet." (new). |

**Copy**
- Lead "Hints stop before the answer. The worked solution uses the cloud, only if you ask."; button "New photo".
- "We read this as"; sample question "Solve for x: 3(x − 2) + 4 = 19"; ConceptChip "Equations with brackets"; pack "Linear equations"; link "That's not right: edit the question".
- Hints header "Hints". Sample hints: "The brackets are wrapped around x − 2. Before you expand them, could you undo the + 4 first?"; "Take 4 from both sides: 3(x − 2) = 15. Now what is multiplying the bracket?"; locked "Hint 3" with "Show hint 3".
- RunHint "Uses the cloud".
- Worked solution steps (sample): "Take 4 from both sides: 3(x − 2) = 15"; "Divide both sides by 3: x − 2 = 5"; "Add 2 to both sides: x = 7"; "Check: 3(7 − 2) + 4 = 3 × 5 + 4 = 19 ✓".
- Buttons "Add to my cards", "Try a similar question".
- Footnote "Saving adds a card and tells your plan to practise equations with brackets."
- Board intro: "Reading the photo, matching the concept and writing hints run on the device. The worked solution and its check run in the cloud, only when asked."
- Photo alt text is the recognised question: "Photo of a handwritten question: 3(x − 2) + 4 = 19".

**Keyboard**
- Capture: Tab order Close, torch, Photos, shutter, Type; Enter or Space on the shutter takes the photo; Escape closes the capture view.
- "That's not right: edit the question" turns the question into a TextField with "Save" (new); Enter saves and hints restart from 1.
- Revealing a hint moves focus to the new hint text; the hint button names say which hint ("Show hint 2").
- "Cancel" on a queued solution is reachable by Tab.

**Acceptance criteria**
- [ ] Reading, concept matching and hints call the Kernel with kind `hint` (image input) and run on the device when the model is ready. The read card has one RunBadge and the Hints header has one RunBadge matching the hints' traces; individual hints carry no badge unless their target differs from the header's.
- [ ] A typed question ("Type") goes straight to the "We read this as" state; there is always a typed alternative to the camera.
- [ ] At most 3 hints; no hint states the final answer (checked on fixtures against the worked solution).
- [ ] Before it runs, "Show worked solution" carries the RunHint "Uses the cloud" and no RunBadge. It runs only after it is pressed, as a cloud `solve` task with code execution; the result's badge is "Cloud".
- [ ] When the code check disagrees, the caution row shows and "Answer checked by running the calculation" does not.
- [ ] Phone: no RunBadge on this screen reads "On this device"; online, reading and hints badge "Cloud". With the network off, a new photo shows the "Hints for this photo" card with "Will run when online", the offline text and the note; the status bar chip count goes up, the QueueIndicator lists it, and "Cancel" removes both.
- [ ] Offline on desktop or tablet with a ready local model: hints keep working on the device; the worked solution queues with "Will run when online", the status bar chip count goes up, it appears in the QueueIndicator, and it can be cancelled.
- [ ] Allowance reached: the banner shows "Worked solutions are paused until 1 December" and hints still work; with no local model, and on any phone, the "Hints on this device still work." sentence is not shown.
- [ ] Device-only workspace: no request leaves the device (no cloud traces), and neither the worked-solution button nor its RunHint renders.
- [ ] "Add to my cards" creates a local flashcard and a plan event for the matched concept; disabled when there is no matching concept.
- [ ] "Try a similar question" opens Practice for the matched concept in its pack (hidden when there is no match).
- [ ] Live region: the hints list is `aria-live="polite"` and each hint is announced once when finished; status changes go through the shell's status region.
- [ ] Copy uses "we", never "I" ("We read this as", "We couldn't read that photo clearly").
- [ ] Under `pointer: coarse` capture controls and hint buttons are at least 44 px, the shutter is 72 px, and RunBadges have a 44 px hit area from a pseudo-element.
- [ ] Reflow: at 320 px wide the layout is one column with no horizontal page scroll; the photo scales to the column.
- [ ] Under reduced motion the streaming caret and status dots stop.

### S3.9 Progress

| | |
|---|---|
| Boards | `W3-Progress`, `W3-Progress-Phone` |
| Who sees it | Learner (any workspace) |
| Route | `/w/:wid/progress` |
| Wave · priority | 3 · Must (from the feature map: Learner model (mastery)) |
| Purpose | Show the learner's streak, mastery per concept and activity, computed on the device, and say who else can see it. |
| shadcn/ui | `pnpm dlx shadcn@latest add card table button`. Hand-built: MasteryMeter, sync line, Stat cards (on `card`). |

**Layout regions**
- Desktop: page head "Progress" with the workspace and sync line. Row of four Stat cards (`grid-4`, two columns below 880 px of stage width, one below 560 px). One card per pack: heading with MasteryMeter and note, then a Table in a focusable `table-wrap` (Concept, Mastery, Last practised, hidden "Action" column with a ghost button). Visibility note at the bottom with an info icon.
- Tablet: Stat cards in two columns; tables as on desktop.
- Phone: title "Progress" with "Synced 2 minutes ago"; two Stat cards (Day streak, Cards due); one card per pack with each concept as a name over a MasteryMeter (no table, no actions). The visibility note follows the pack cards (not drawn on the phone board).

**Components**: Stat, Card, MasteryMeter, Table, Button, sync line, info note.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Local state available | As drawn. |
| Offline | No network | Subtitle reads "<workspace> · saved on this device, will sync when you're back online" (new, not on a board). |
| Not synced yet | Offline study waiting | Same as offline until the outbox flushes; then "synced just now". |
| No activity | New learner | Stats show 0 and each concept "Not started"; note "Practise a concept to start tracking it." (new, not on a board). |
| Personal workspace | No teachers | Visibility note reads "Only you can see this." (new, not on a board). |

**Copy**
- Subtitle "Bright Path Coaching · saved on this device, synced 2 minutes ago".
- Stats: "Day streak" "9" "Longest this term"; "Concepts secure" "13/22" "Across 2 packs"; "Questions this week" "86" "71 correct first time"; "Cards due" "12" "Tomorrow: 5".
- Pack card: "Linear equations" with note "5 of 12 concepts secure"; table headers "Concept", "Mastery", "Last practised", hidden "Action".
- Rows (sample): "One-step equations" 4 "Monday" Review; "Two-step equations" 1 "Yesterday" Practise; "Variables on both sides" 1 "Yesterday" Practise; "Equations with brackets" 2 "Tuesday" Review; "Word problems" 0 "Not yet" Practise.
- Action rule from this board: level 0 or 1 "Practise", level 2 or above "Review". (Differs from Pack home; see gaps.)
- Visibility note: "Your teachers at Bright Path Coaching see your mastery and activity for their packs. Teachers don't see your notes."

**Keyboard**
- Tab order: sync line (if interactive), the table wrapper (scrollable, focusable), table action buttons in row order. Stat cards are not focusable.
- Table action buttons' accessible names include the concept ("Practise Two-step equations").

**Acceptance criteria**
- [ ] All numbers come from local derived state (event replay) and render with the network off.
- [ ] No RunBadge appears (nothing here is AI output).
- [ ] The visibility note names the current workspace and appears whenever the workspace has teachers; it says "Teachers don't see your notes." and never says notes are shared.
- [ ] Only the teacher-visible summary (`workspaces/{wid}/progress/{uid_pid}`) is written for teachers; notes and raw events are not.
- [ ] "Practise" opens Practice for that concept; "Review" opens Cards for that concept.
- [ ] Mastery meters always show the level name (not colour alone) and have accessible names "Mastery n of 4: <name>".
- [ ] Table has a caption or `aria-labelledby` to the pack heading; column headers use `scope="col"`; the table wrapper is focusable with a visible focus ring and its header row stays visible when it scrolls.
- [ ] Live region: a sync status change ("synced just now") is announced through the shell's polite status region.
- [ ] Under `pointer: coarse` action buttons are at least 44 px tall.
- [ ] Reflow: at 320 px wide and at 200% zoom there is no horizontal page scroll (the desktop table scrolls inside its wrapper if needed); phone has no table.

### S3.10 Planner

| | |
|---|---|
| Boards | `W3-Planner` |
| Who sees it | Learner (any workspace) |
| Route | `/w/:wid/planner`; change goal dialog `?goal=1` (new) |
| Wave · priority | 3 · Must (Adaptive daily plan); Could (Planner actions) |
| Purpose | Show the next 7 days of the plan the device builds from mastery, due cards and the goal, and let the learner adjust it. |
| shadcn/ui | `pnpm dlx shadcn@latest add card badge button toggle dialog radio-group field label select popover calendar skeleton tooltip`. Hand-built: StreamText, RunBadge variants, RunHint, day cards. |

**Layout regions**
- Desktop: page head "Planner" with the goal line and "Change goal" (edit icon). A 7-column grid of day cards (8 px gap): today's card has the primary border and "· today"; each card lists session Tags (learn, practice, cards icons) and "~30 min"; a rest day shows "Rest day". Below, the card "How this plan is made" with RunBadge, explanation and two buttons.
- Tablet and phone (not drawn): below 880 px of stage width the week becomes a vertical list of day cards, one per row, today first (new layout, not on a board).

**Components**: Card, Tag (with icon), RunBadge, Button (toggle), Dialog (change goal), StreamText (rearrange), Skeleton.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Plan built | As drawn, RunBadge "On this device" (or "Cloud" with no local model or on a phone). |
| Rebuilding | Morning, after practice, after a setting change | Status "Building today's plan on this device…" (Today copy) over skeleton day cards (new use). |
| Rest on Sundays on | Toggle pressed | Button pressed (`aria-pressed="true"`, check icon); Sunday shows "Rest day"; plan rebuilds. |
| Rearranging | "Ask the cloud to rearrange my week" | Status "Asking the cloud…"; result shows the proposed week with RunBadge "Cloud" and "Use this week" / "Keep my plan" (new, not on a board). Nothing changes until the learner confirms. |
| Rearrange offline | Same, no network | Queued card "Rearrange my week", RunBadge "Will run when online", "You're offline. This will run when you're back online.", "Cancel". |
| Rearrange, allowance reached | Kernel rule 7 | Button disabled with "Your workspace has used this month's cloud allowance." under it. |
| Rearrange, device-only workspace | Policy | Button not shown. |
| Plan couldn't be built | Plan task failed | Today's failed copy: "That didn't work. Your cards and practice are still in the Library." with "Try again". |

**Copy**
- Goal line (sample) "Physiology exam · 15 January · 30 minutes a day"; button "Change goal".
- Day labels "Thu 20 · today", "Fri 21", …; tags such as "Preload", "Afterload", "Stroke volume", "5 cards"; "~30 min"; "Rest day".
- Card heading "How this plan is made"; text "Each morning, and after you practise, your device rebuilds the next 7 days from your mastery, due cards and exam date. Days you miss roll forward."; buttons "Rest on Sundays", "Ask the cloud to rearrange my week".
- Change goal dialog uses the S3.2 goal fields and copy, with buttons "Save" and "Cancel" (new).

**Keyboard**
- Day cards are not focusable (summaries); Tab goes Change goal, RunBadge, Rest on Sundays, Ask the cloud.
- "Rest on Sundays" toggles with Enter or Space.
- Change goal dialog: focus moves to its first field; Escape or "Cancel" closes it and returns focus to "Change goal".

**Acceptance criteria**
- [ ] The plan card RunBadge matches the plan task trace.
- [ ] The 7 days render from the locally stored plan with the network off.
- [ ] Toggling "Rest on Sundays" persists, rebuilds the plan on the device, and announces "Plan updated" (new) in the shell's polite status region.
- [ ] "Ask the cloud to rearrange my week" never applies changes without the learner confirming; the proposal carries a Cloud badge.
- [ ] Offline, the rearrange request queues, the status bar chip count goes up, and it appears in the QueueIndicator.
- [ ] Device-only workspace: the cloud button does not render.
- [ ] The change goal dialog is a shadcn `dialog` (Radix): focus stays inside it, the page behind cannot be reached by Tab or a screen reader, Escape cancels, and focus returns to "Change goal".
- [ ] Under `pointer: coarse` buttons are at least 44 px tall and the RunBadge has a 44 px hit area from its pseudo-element.
- [ ] Reflow: below 880 px of stage width the week is a vertical list; at 320 px wide there is no horizontal page scroll.

### S3.11 Notes

| | |
|---|---|
| Boards | `W3-Notes`, `W3-Notes-Empty` |
| Who sees it | Learner (any workspace); teachers in the workspace don't see them |
| Route | `/w/:wid/notes` |
| Wave · priority | 3 · Should (from the feature map: Personal notes and highlights) |
| Purpose | All of the learner's highlights and notes in one place, grouped by concept, with a link back to the source. Teachers in the workspace don't see them. |
| shadcn/ui | `pnpm dlx shadcn@latest add card input field label toggle-group button empty dialog drawer select textarea input-group badge tooltip`. Hand-built: citation chip (link), DictationField mic, RunBadge variants (on saved AI text). |

**Layout regions**
- Desktop: page head "Notes" with the privacy line and primary "New note" (plus icon). Toolbar row: search field (320 px). Then one collapsible section per course (h2 course title, with the count), units inside it, with note cards: highlighted text in the reading face with the mark background (when the note has a highlight), the learner's note text, and a row with the citation chip and the date.
- Phone: reached from More in the bottom dock (More is current). Title "Notes", then the list or the empty state. "New note" sits under the title (not drawn).

**Components**: Card, TextField (search), Segmented control, Button, citation chip (Link), EmptyState, Dialog, Sheet, RunBadge (only on saved AI text), Dock.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| By course | Default (and the only grouping: a "Group by" control was dropped, search covers finding) | One collapsed section per course; opening it lists its units and their notes, newest first. |
| Empty | No notes | EmptyState: heading "No notes yet", text "Highlight text while you learn, or add a note to any concept. Teachers don't see your notes.", primary "Open Study". |
| No search results | Search with no match | "No notes match “<query>”." (new, not on a board). |
| Saved AI text | Note saved from an explanation ("Save to notes") | The saved text keeps a small RunBadge with where it originally ran (new, follows the "every AI result" rule). |
| New note | "New note" | An inline form under the page head (no Dialog: it is one field) with the "New note" TextArea, an optional Unit select and "Save note". Escape or Cancel closes it and returns focus to "New note". |

**Copy**
- Subtitle "Your highlights and notes. Teachers in this workspace don't see them."; button "New note"; search placeholder and label "Search notes".
- Sample: section "Stroke volume", highlight "end-diastolic volume minus end-systolic volume", note "Jug analogy: what's in the glass is the stroke volume.", chip "Slide 12", "Yesterday". Section "Preload and the Frank–Starling law", note "Preload = stretch before contraction. Ask Dr Ali about the link to venous return.", chip "Slide 13", "Monday".

**Keyboard**
- Tab order: New note, search, then each course section and each card's actions.
- Search filters as you type; Escape clears the search.
- Citation chip opens the Learn route for that concept scrolled to the cited paragraph, with the source panel (S5.6) open.
- New note form: focus moves to the text area; Escape closes it and returns focus to "New note".

**Acceptance criteria**
- [ ] Notes are read from and written to local storage first and sync to the person's own account as `note` records (`users/{uid}/records`); the screen works fully offline.
- [ ] Notes are never written to any workspace document; a teacher account cannot read them (rules test).
- [ ] The privacy line ("Teachers in this workspace don't see them." / "Teachers don't see your notes.") is always visible on desktop and in the empty state on phone, and never promises more than that.
- [ ] "Open Study" opens Study (Today's queue and units). Each note's "Open" goes to its concept in Learn, scrolled to the highlight.
- [ ] Live region: search results update as the learner types and the result count is announced politely.
- [ ] Highlights keep the mark background and are not colour alone (the card also says it is a highlight to screen readers: "Highlight: …").
- [ ] The New note form is inline (not modal), so the page stays reachable. Focus returns to "New note" on close.
- [ ] Under `pointer: coarse` cards' actions, buttons and segmented options are at least 44 px, and citation chips have a 44 px hit area from a pseudo-element.
- [ ] Phone: Notes is reached from More. Reflow: at 320 px wide there is no horizontal page scroll and the search field shrinks to the column.

## Wave 4 · Teacher and admin

Shared rules for every screen in this wave:

- **Roles and dock.** Each person has one role. Teacher sees the teacher dock set (Home, Library, Pack Builder, Batches, Assignments, Tests, Insights). Owner and Admin can do everything a Teacher can, so they see the teacher set, a divider, then the admin set (Members, Usage, Policy, Plan), as the Dock card and the design-system README say. There is no admin-only dock or phone bar: the admin set never shows on its own (`NAV.admin` and `PHONE_NAV.admin` are not used alone). Learners never see these routes; a learner who opens one is sent to `/w/:wid/today`. Phone dock: Teacher uses `PHONE_NAV.teacher` (Home, Library, Batches, Insights, More); Owner and Admin use `PHONE_NAV.owner` (Home, Insights, Usage, Members, More). The rest of the apps sit in the More sheet.
- **Dense owner dock.** The Owner and Admin dock carries the class `dock--dense`. On windows at least 600 px wide and at most 860 px tall, its items hide their visible labels and stay at least 44 px tall; each label stays in the DOM as the item's accessible name and shows as a Tooltip on hover and focus. The teacher dock never goes dense.
- **Workspace switcher label** on these boards: "Bright Path Coaching" with the role line "Teacher" or "Owner".
- **Data.** Teacher-visible learner data comes only from `workspaces/{wid}/progress/{uid_pid}` (summary written by the learner's client: mastery per concept, counts, lastActive) and from `tests/{tid}/submissions/{uid}`. Never read `users/{uid}/events`, `users/{uid}/state` or `users/{uid}/notes`. Learners' notes are never shown to teachers.
- **Allowance figures.** Teachers never see cloud allowance figures (use, limit or money). When the allowance is used up, a teacher sees only the allowance-reached copy on the action they tried. Money estimates appear only to Owners and Admins, on Usage, shown as `[est.]`.
- **Phones.** The phone layout is the phone web app. Phones have no on-device tutoring or grading: AI work on a phone runs in the cloud online, or waits with "Will run when online" offline.
- **Offline.** All lists and dashboards read from the Firestore persistent cache, so they open offline with the last synced data and the StatusBar shows "Offline". Actions that change access or membership (invite links, invites, roles, removal, policy, scheduling a test, assigning) need the server to accept them. When offline these buttons stay enabled and pressing one shows a Toast: "You're offline. Try this again when you're back online." (new, not on a board).
- **Confirmations.** Removing members, exiting a test, publishing and replacing an invite link use a Dialog that states the consequence. Every Dialog is a shadcn (Radix) `dialog`, and every confirmation is a shadcn (Radix) `alert-dialog`: focus is trapped, the page behind is inert, Escape cancels, and focus returns to the opener. Confirmations that end something (Remove, Exit test, Submit, New link) put initial focus on the safe action ("Cancel" or "Keep working"); other dialogs focus their first field.
- **Splits and container queries.** Two-column layouts use three classes: `split` (2 : 1, Usage), `split-side` (a 240 to 300 px list beside the detail, Batches and Review), `split-aside` (main beside a 280 to 360 px aside, Test builder). The stage is a size container (`container: stage / inline-size`). When the stage is narrower than 880 px, every split becomes one column and `grid-3` and `grid-4` become two columns. Below 560 px, `grid-2`, `grid-3` and `grid-4` become one column. Layout follows the stage width, not the viewport, so the dock or an open side Panel narrows it.
- **Tables.** Every table sits in a `table-wrap` that scrolls inside itself, is focusable (`tabindex="0"`, `role="region"`, `aria-label` naming the table) with a visible focus ring, and keeps its header row sticky while the table scrolls. Tables that must stack on phone add `table--stack` and a `data-label` on every body cell; they stack into label and value rows when their wrap is under 520 px wide. (The boards draw the wrap without `tabindex`, `role` or `aria-label`; add them.)
- **Touch.** Under `pointer: coarse`, buttons (including small ones), tabs, menu items, segmented options and icon buttons are at least 44 px; RunBadges keep their visual size and get a 44 px hit area.
- **Forced colours.** Under `forced-colors: active`, selected states (segmented options, current dock item, selected rows) show a Highlight outline, progress bars and mastery segments draw in Highlight, and RunBadges, chips and Tags get a CanvasText border. No state may rely on a background or shadow alone.
- **Skip link and announcements.** Every screen starts with a "Skip to content" link to the stage and has one polite live region (`#sr-status`) for status announcements.
- **Building blocks.** The web app is built on shadcn/ui with `lucide-react` icons. Each screen's "shadcn/ui" row lists the install command (run in `apps/web`) and the hand-built components it also needs, following `SHADCN.md`. The shell pieces are the same on every docked screen: `sidebar` (desktop and tablet Dock), `button`, `badge`, `dropdown-menu`, `popover`, `kbd` (StatusBar), `command` (CommandPalette), `tooltip`, `drawer` (phone WorkspaceSwitcher and More), `sonner` (Toast). The StatusBar and the phone dock bar are hand-built.
- **Sample data.** Names, counts, dates and percentages on the boards are sample data. Bracketed values (`[est.]`, `[N]`, `[PLAN NAME]`, `[PRICE]`) are placeholders and must render as real values from their source, never as the bracket text, except `[PLAN NAME]` and `[PRICE]`, which stay as placeholders until billing is decided.

### S4.1 Teacher home

| | |
|---|---|
| Boards | `W4-TeacherHome` |
| Who sees it | Teacher, Admin, Owner (organisation or group workspace) |
| Route | `/w/:wid/home` |
| Wave · priority | 4 · Must (from the feature map: Batch mastery dashboard; there is no feature-map row for Home itself) |
| Purpose | The teacher's landing page: what needs them now, how each batch did this week, and what's coming up. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button badge dropdown-menu popover kbd command tooltip drawer sonner card item skeleton empty` · hand-built: StatusBar, phone dock bar, MasteryMeter |

**Layout regions**
- Desktop: shell with StatusBar and Dock (Home current). Stage uses the wide dashboard width (1200 px cap). Page head: title "Home", subtitle is today's full date ("Thursday, 20 November"). Row of three equal interactive cards (Needs you, Weak spot, Built) in `grid-3`. Below it two equal columns in `grid-2`, top aligned: "This week" card (left) and "Coming up" card (right).
- Tablet: no board. By the container rules, a stage under 880 px puts the three cards in two columns (the third wraps to a second row); the two sections stay side by side until the stage is under 560 px.
- Phone: no board. Stage under 560 px: cards and sections stack in one column in the desktop order, with the phone dock (Home current).

**Components**: StatusBar, Dock, WorkspaceSwitcher, Card (interactive, as links), List, MasteryMeter, Link, Skeleton, EmptyState.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Teacher has batches and activity | Three cards: overline "Needs you", title "12 marks to confirm", text "Provisional marks on written test answers"; overline "Weak spot", title "Variables on both sides", text "Batch 8B · 14 of 20 below Practising"; overline "Built", title "Ratios and proportional reasoning", text "2 things to review before publishing". "This week" rows: batch name, "17 of 18 active", MasteryMeter with level name. "Coming up" rows: "Chapter 4 test · 8A, 8B" with "Friday 21 Nov · 36 of 38 downloaded"; "Linear equations due" with "Friday 28 Nov · 16 of 38 done". |
| Card has nothing to show | No marks to confirm, no weak concept, or no built pack waiting for review | That card is not rendered; remaining cards keep their order and fill the row left to right. (new, not on a board) |
| Loading | First open with an empty cache | Skeleton in the shape of the three cards and two sections, shown after 300 ms. |
| No batches yet | Workspace has no batches the teacher belongs to | EmptyState: title "No batches yet", text "Create a batch and share its invite link. Your batches' progress shows up here.", primary "Go to Batches" (new, not on a board). |
| Offline | No network | Same content from cache; StatusBar shows "Offline". |

**Copy**
- Title "Home". Section headings "This week", "Coming up". Section links "Insights" (This week) and "Tests" (Coming up).
- Card overlines "Needs you", "Weak spot", "Built".

**Keyboard**
- Tab order: Skip to content, StatusBar, Dock, the three cards left to right, the "Insights" link in This week, the "Tests" link in Coming up. Each card is one link; Enter opens it.
- Ctrl K opens the command palette.

**Acceptance criteria**
- [ ] "Needs you" links to Marks to confirm (S4.7) for the test with the most marks left to confirm; its count is the number of written test answers in the teacher's tests whose mark counts and is not yet confirmed.
- [ ] "Weak spot" links to `/w/:wid/insights?batch=<bid>&pack=<pid>` for the weakest concept found by the weak rule in S4.4; its meta reads "<Batch> · <n> of <total> below Practising".
- [ ] "Built" links to the Pack Builder review of the newest pack that has finished building and is not yet published; its title is that pack's title and its meta counts items still flagged for review.
- [ ] "This week" shows one row per batch the teacher teaches, with active learners this week ("<active> of <total> active") and a MasteryMeter of the batch's average level for its current assignment, with the level name visible.
- [ ] No RunBadge appears on this screen (no AI results are shown).
- [ ] The page renders from cache with the network off, and the StatusBar shows "Offline".
- [ ] Container queries: with the stage at 900 px the cards sit three across; at 800 px two across; at 500 px one column. Resizing the window with the dock present changes layout at those stage widths, not at viewport widths.
- [ ] On a 1366 × 768 window as Owner, the dock is dense (icons only, names as accessible names and Tooltips) and nothing in it scrolls or overflows.
- [ ] Under `pointer: coarse` all cards and links are at least 44 px tall.
- [ ] At 320 px width and at 400% zoom the cards and sections stack in one column with no horizontal page scroll.
- [ ] Under forced colours the current dock item is outlined and the MasteryMeter segments stay visible.

### S4.2 Batches

| | |
|---|---|
| Boards | `W4-Batches` |
| Who sees it | Teacher (batches they teach), Admin and Owner (all batches) |
| Route | `/w/:wid/batches/:batchId?` (no id: select the first batch in the list) |
| Wave · priority | 4 · Must (from the feature map: Invites and roles; Workspaces: personal, group, organisation) |
| Purpose | List batches, show one batch's learners and progress, and manage the batch invite link and QR code that let learners join. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button badge dropdown-menu popover kbd command tooltip drawer sonner item card tabs table avatar dialog alert-dialog empty skeleton` · hand-built: StatusBar, phone dock bar, MasteryMeter, QR code image drawn from the link |

**Layout regions**
- Desktop: `split-side`: batch list (240 to 300 px) on the left, batch detail on the right (24 px gap). Left: heading "Batches" with a small "New batch" button, then a List of batches (icon, name, meta "18 learners · 2 packs"); the selected batch has `aria-current="true"` and the selected fill. Right: header with batch name (h2), subtitle ("Grade 8 maths · Tuesdays and Thursdays"), "Assign a pack" primary button and a "Batch actions" IconButton. Then the invite link card: a 72 px QR thumbnail on the left, then label "Invite link", the link in mono and the meta line, with the four buttons on the right. Then Tabs (Learners, Packs, Teachers, each with a count). Then the learners Table.
- Tablet: no board. Stage under 880 px: the split becomes one column, list above the detail.
- Phone: no board. Same single column with the phone dock; the learners table uses `table--stack`, so each learner becomes a block of labelled rows (Learner, Linear equations, Last active, Device). (new, not on a board)

**Components**: List, Button, IconButton, Card, Tabs (in-page tablist), Table, MasteryMeter, Dialog, Toast, Popover (menus), EmptyState.

**Invite link model.** Learners join only by invite link or QR code; there is no typed short code. Each link is an `invites/{code}` document whose ID is a 128-bit random value (knowing it is the capability), with `role` (Learner), `batchIds`, `expiresAt`, `maxUses`, `uses`, `disabled`. The link is `https://<app host>/join/<full code>`. The card shows it shortened in mono ("learn.example/join/8B-…"). "Copy link" copies the full link; "Show QR code" shows the same link as a QR code.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Batch selected, link active | Invite link card: QR thumbnail, label "Invite link", link "learn.example/join/8B-…", meta "Learners join as Learner · expires 30 November · 20 of 30 uses", buttons "Copy link", "Show QR code", "New link", "Turn off link". |
| Link copied | Copy link | Toast: "Invite link copied" (new, not on a board). |
| QR code | Show QR code | Dialog title "Join Batch 8B", a large QR code with the caption "Scan to join", the shortened link in mono, buttons "Copy link" and "Close" (new, not on a board). |
| New link confirm | New link | Dialog title "Make a new invite link?", body "The current link and QR code stop working at once. Learners who already joined stay in Batch 8B.", buttons "Cancel" (initial focus) and "Make new link" (new, not on a board). |
| Link turned off | Turn off link | Link shown struck through in muted text, QR thumbnail dimmed, meta "Turned off. Learners can't join with this link.", buttons "Turn on" and "New link" (new, not on a board). |
| Link expired | `expiresAt` passed | Meta "Expired on 30 November. Make a new link to let more learners join.", button "New link" (new, not on a board). |
| Link used up | `uses` equals `maxUses` | Meta "All 30 uses taken. Make a new link to let more learners join.", button "New link" (new, not on a board). |
| No batches | Workspace has none | EmptyState in the detail area: title "No batches yet", text "A batch groups learners so you can assign packs and see their progress. Each batch gets its own invite link.", primary "New batch" (new, not on a board). |
| No learners | Batch has no members | Learners tab shows: "No learners yet. Share the invite link or QR code to add them." (new, not on a board). |
| Loading | Opening | Skeleton list rows on the left; skeleton card and 5 skeleton table rows on the right. |
| Offline | No network | Cached data; Copy link and Show QR code still work; New link, Turn off link and Turn on show the shared offline Toast. |

**Copy**
- "Batches", "New batch", "Assign a pack", IconButton name "Batch actions".
- Tabs: "Learners", "Packs", "Teachers" with mono count pills.
- Learners table headers: "Learner", the current pack's title ("Linear equations"), "Last active", "Device", and a hidden "Actions" header. Row action IconButton name "Actions for <name>". The same header text is each cell's `data-label` (the actions cell has none).
- Learners table region name: "Learners in Batch 8B" (new, not on a board).
- QR images' accessible name: "QR code for the Batch 8B invite link" (new, not on a board).
- Device column values: "Offline tutoring ready", "Cloud tutoring", "Not set up".
- Last active values: "Today", "Yesterday", "3 days ago".

**Keyboard**
- Tab order: Skip to content, New batch, batch list links, Assign a pack, Batch actions, Copy link, Show QR code, New link, Turn off link, tablist (one stop; Left and Right move, Home and End jump), the table region (arrow keys scroll it), then the table's row action buttons.
- Enter on a batch link changes the detail and moves focus to the batch name heading.
- "Assign a pack" opens the Assign dialog (S4.3) over this route with `?assign=1`, with this batch preselected; Escape closes it and focus returns to the button.

**Acceptance criteria**
- [ ] No typed or short join code appears anywhere on the screen. The card shows the link shortened and never the full 128-bit code as text; Copy link writes the full invite link to the clipboard and shows the Toast.
- [ ] "Show QR code" opens a shadcn (Radix) Dialog whose QR code encodes the same full link as Copy link; Escape or Close closes it and focus returns to "Show QR code".
- [ ] "New link" opens the confirmation as a shadcn (Radix) AlertDialog with initial focus on "Cancel"; confirming sets `disabled` on the old invite and creates a new one with the same role and batch in one write batch; the old link and old QR code then fail to join.
- [ ] "Turn off link" sets `disabled: true` without a dialog and the card switches to the turned-off state; "Turn on" reverses it.
- [ ] Expired and used-up links show their states without any user action.
- [ ] Learners table shows MasteryMeter with the level name for the column's pack, from the progress summary only.
- [ ] Teachers see only batches whose `batchIds` include theirs; Admin and Owner see all.
- [ ] Offline: the screen renders from cache; access-changing buttons show the offline Toast and change nothing.
- [ ] No RunBadge on this screen.
- [ ] Container queries: the list sits beside the detail when the stage is 880 px or wider and above it when narrower.
- [ ] The learners table wrap is focusable with a visible focus ring and a region name; its header row stays visible while the table scrolls inside the wrap.
- [ ] The learners table has `table--stack` and a `data-label` on every body cell except actions; with its wrap under 520 px it shows one labelled block per learner and no sideways scroll.
- [ ] Under `pointer: coarse` buttons, tabs, row action buttons and list rows are at least 44 px.
- [ ] At 320 px and 400% zoom the page does not scroll sideways.
- [ ] Under forced colours the selected batch row and the selected tab are outlined.

### S4.3 Assignments and assigning a pack

| | |
|---|---|
| Boards | `W4-Assignments`, `W4-Assign` |
| Who sees it | Teacher, Admin, Owner |
| Route | `/w/:wid/assignments`; Assign dialog `?assign=1` (also over `/w/:wid/batches/:batchId`) |
| Wave · priority | 4 · Must (from the feature map: Publish and offline sync; the Teacher insights journey step "Assign and track") |
| Purpose | Show what each batch is working on, how many learners have it on their device and how many are done, and assign a published pack version to batches with a due date and goal. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button badge dropdown-menu popover kbd command tooltip drawer sonner table progress dialog form field label input select checkbox calendar input-group textarea alert spinner empty` · hand-built: StatusBar, phone dock bar, DictationField |

**Layout regions**
- Desktop: wide stage. Page head: title "Assignments", subtitle "What your batches are working on", primary "Assign a pack" with plus icon. Table with columns Pack (title bold, meta line below), Batches, Due, On devices (numeric), Done (progress bar 120 px plus "16/38"), row actions.
- Assign dialog: 560 px Dialog centred over a scrim. Fields top to bottom: Pack (Select), Batches (fieldset of Checkboxes with learner counts), Due and "Learners should" side by side (`grid-2`), Message (optional, with dictation), consequence note, footer buttons.
- Tablet: no board. Same table, scrolling inside its focusable wrap; dialog keeps 560 px max width.
- Phone: no board. The table uses `table--stack`, so each assignment becomes a labelled block (Pack, Batches, Due, On devices, Done); the dialog becomes a full-height Sheet with the same fields in one column. (new, not on a board)

**Components**: Table, Progress (bar), IconButton, Button, Dialog, Select, Checkbox, TextField (date), DictationField, Toast, EmptyState, Popover (row menu), Sheet (phone).

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Assignments exist | Rows: "Linear equations" / "Version 1 · reach Secure", "8A, 8B", "Fri 28 Nov", "36/38", Done "16/38"; "Two-step equations: extra practice" / "Remedial · version 1", "8B", "Sat 22 Nov", "18/20", Done "5/20"; "Integers and rational numbers" / "Version 2 · finish all practice", "8A, 8B", "Fri 14 Nov", "38/38", Done "34/38". Every Done bar uses the default (primary) progress tone. |
| Empty | No assignments | EmptyState: title "Nothing assigned yet", text "Assign a pack to a batch. It downloads to learners' devices and shows on their Today with the due date.", primary "Assign a pack" (new, not on a board). |
| Dialog open | Assign a pack | Title "Assign a pack". Pack "Linear equations · version 1". Batches "Batch 8A" / "18 learners" (checked), "Batch 8B" / "20 learners" (checked). Due "Friday, 28 November". Learners should "Reach Secure on every concept". Message "Focus on word problems before the test." Note "The pack downloads to learners' devices on their next sync. It shows on their Today with the due date." Buttons "Cancel", "Assign to 38 learners". |
| No batch selected | All batch boxes unchecked | Confirm button reads "Assign"; pressing it shows the group error "Pick at least one batch." under the fieldset (new, not on a board). |
| Assigning | Confirm pressed | Confirm shows a spinner and "Assigning…", Cancel disabled (Dialog card "Confirming"). |
| Assigned | Write accepted | Dialog closes; Toast "Linear equations assigned to 38 learners" (new, not on a board); the new row appears at the top. |
| Error | Write rejected | Banner inside the dialog: "Couldn't assign this pack. Check your connection and try again." Buttons enabled again (new, not on a board). |
| Offline | Confirm while offline | Shared offline Toast; dialog stays open with values kept. |

**Copy**
- Table headers: "Pack", "Batches", "Due", "On devices", "Done", hidden "Actions". Row action names "Actions for Linear equations", "Actions for Two-step equations", "Actions for Integers" on the board; build them as "Actions for <pack title>". Each header text is its cells' `data-label`.
- Table region name: "Assignments" (new, not on a board).
- "Learners should" options: "Reach Secure on every concept", "Finish all practice" (the second is taken from the table meta "finish all practice").
- Message label "Message" with "(optional)"; mic IconButton "Dictate".
- Confirm label pattern: "Assign to <n> learners", where n counts distinct learners across the checked batches.

**Keyboard**
- Page: Skip to content, Assign a pack, the table region, then each row's actions button.
- Dialog: focus starts on Pack; Tab through Batches checkboxes (Space toggles), Due, Learners should, Message, mic, Cancel, Assign. Enter in a text field does not submit; the confirm button does. Escape cancels. Hold Ctrl+Space in Message to dictate.

**Acceptance criteria**
- [ ] Assigning writes one `assignments/{aid}` with `packId`, `version`, `batchIds`, `dueAt` and the goal; learners' clients pick it up on next sync.
- [ ] Only published versions are offered in Pack; the label reads "<title> · version <n>" ("Linear equations · version 1" on the board).
- [ ] The confirm label updates as batches are checked, with learners in two batches counted once.
- [ ] "On devices" counts learners whose device reports the assigned version downloaded; "Done" counts learners who met the goal. Done bars use the default progress tone whatever the due date.
- [ ] Dictation in Message follows DictationField: speech is transcribed in the cloud, so dictation needs a connection, and offline it shows the DictationField offline copy; typing always works; the status line is polite live; voice never submits the dialog.
- [ ] The dialog is a shadcn (Radix) Dialog; focus is trapped, Escape closes it, and focus returns to the opener (the page button or the Batches button).
- [ ] Back closes the dialog because it is opened with `?assign=1`.
- [ ] No RunBadge on this screen except inside the Message field: finished dictation shows "Transcribed in the cloud, tidied up on this device." with the Cloud and On this device RunBadges, as the DictationField card says.
- [ ] The table wrap is focusable with a region name and a sticky header row; with its wrap under 520 px the table stacks into labelled blocks (`table--stack`, `data-label` on each cell) with no sideways scroll.
- [ ] Under `pointer: coarse` buttons, checkboxes and row action buttons are at least 44 px; checkboxes have their whole label as the target.
- [ ] At 320 px the dialog becomes a Sheet with one-column fields and no horizontal scroll.
- [ ] Under forced colours the Done bars and checked checkboxes stay visible.

### S4.4 Insights

| | |
|---|---|
| Boards | `W4-Insights`, `W4-Insights-Tablet`, `W4-Insights-Phone`, `W4-Insights-Dark`, `W4-Insights-States` |
| Who sees it | Teacher, Admin, Owner |
| Route | `/w/:wid/insights?batch=&pack=`; learner drawer `&learner=:uid` (new, not in the routes table) |
| Wave · priority | 4 · Must (from the feature map: Batch mastery dashboard) · remedial pack Should (Remedial mini-pack) |
| Purpose | Show where a batch is weak on a pack at a glance, open any learner's detail, and make a short remedial pack for the weak concepts in one click. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button badge dropdown-menu popover kbd command tooltip drawer sonner select card alert table scroll-area sheet item spinner skeleton empty` · hand-built: StatusBar, phone dock bar, Heatmap (on `table` with role `grid`, plus `tooltip`), Panel (desktop aside), MasteryMeter, StepProgress, RunHint; RunBadge is custom `badge` variants |

**Data and rules**
- Mastery comes from each learner's `progress/{uid_pid}` summary. No AI runs to draw this screen.
- **Weak rule:** a concept is weak when half or more of the learners who opened the pack are below level 2 (Practising). Learners who haven't opened the pack are not counted as weak (not started is not the same as struggling); they are shown as their own figure, "<n> haven't started", beside the weak count. With nobody started, nothing is weak and the stat shows "–" with "Nobody has practised yet".
- The desktop heatmap keeps pack order and flags weak columns ("Weak concepts are flagged"). The phone list is sorted weakest first ("Weakest concepts first.").
- **Remedial pack:** a cloud Pack Builder job (Kernel rule 1: long output, `ONLY_IN_CLOUD`; queued if offline) that targets only the weak concepts, using the questions learners got wrong. Result is a draft pack; nothing reaches learners until the teacher reviews and assigns it.
- **RunHint and RunBadge.** "Make a remedial pack" carries the RunHint "Uses the cloud" before it runs. RunBadge appears only on the result (the finished draft) or on a queued job ("Will run when online").

**Layout regions**
- Desktop: wide stage plus the learner drawer as a 380 px side Panel on the right when open. Page head: title "Insights", subtitle "Batch 8B · Linear equations · 20 learners, 8 shown", two Selects on the right (Batch 200 px, Pack 220 px). Row of four Stat cards (`grid-4`). Warning Banner whose actions are the RunHint "Uses the cloud" followed by primary "Make a remedial pack". Card "Mastery by concept" with the note "Weak concepts are flagged", ghost "Export", the Heatmap (scrolls sideways inside the card) and the legend.
- Dark (`W4-Insights-Dark`): the desktop layout in the dark theme.
- Tablet (`W4-Insights-Tablet`): same order; the stage is under 880 px so the stats sit 2 × 2; command bar narrower. Drawer opens over the stage.
- Phone (`W4-Insights-Phone`): title "Insights", meta "Batch 8B · Linear equations", warning Banner without actions, hint line, List of concepts weakest first (title, meta, compact MasteryMeter with its level digit), full-width large primary "Make a remedial pack". No heatmap. Drawer becomes a Sheet. The RunHint "Uses the cloud" sits directly above the button (new, not on a board).

**Components**: Select, Stat, Banner, Button, RunHint, Heatmap, Tooltip, Panel (learner drawer), Sheet (phone), MasteryMeter, List, StepProgress, RunBadge, Card, EmptyState, Skeleton.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Batch and pack chosen, data present | Stats: "Active this week" "17/20" note "3 haven't opened the pack"; "Average mastery" "1.9" note "Practising"; "Weak concepts" "2" note "Half the batch below Practising"; "Marks to confirm" "12" note "Written test answers". Banner title "Variables on both sides and Word problems are weak", text "14 of 20 learners are below Practising. A short remedial pack targets just these two concepts.", RunHint "Uses the cloud", action "Make a remedial pack". |
| No weak concepts | Weak rule finds none | Banner not shown; "Weak concepts" stat shows "0". |
| No data yet | Pack assigned, nobody has practised | EmptyState: title "No practice yet", text "Mastery appears here after learners start this pack. 36 of 38 have it on their devices." |
| Making a remedial pack | After Make a remedial pack | Card replaces the banner: heading "Remedial pack: 2 concepts", StepProgress: "Picking questions learners got wrong" (Done), "Writing new practice" with detail "Variables on both sides" (Running), then the RunHint "Uses the cloud". No RunBadge while it runs. |
| Remedial queued | Make a remedial pack while offline | Same card with the steps waiting, RunBadge "Will run when online" and the line "You're offline. This will run when you're back online." (design-system copy). |
| Remedial ready | Build finished | Card: heading "Two weak concepts: extra practice", meta "2 concepts · 12 questions · draft", Cloud RunBadge (placement new, not on a board), buttons "Review and assign to Batch 8B" (primary) and "Discard". |
| Allowance reached | Workspace cloud allowance used up | "Make a remedial pack" stays visible; pressing it shows inline under the banner: "Your workspace has used this month's cloud allowance. On-device tutoring still works." (design-system copy), and no job starts. |
| Stale data | Some learners haven't synced | Neutral Banner: title "3 learners haven't synced since Monday", text "Their latest offline study shows up when they're next online." |
| Cell focus | Keyboard on a heatmap cell | Focus ring on the cell; Tooltip "Meera Fernandes · Variables on both sides · 0 Not started. Press Enter for details." |
| Learner drawer | Enter or click on a cell or learner | Panel titled with the learner's name: meta "Batch 8B · last active yesterday · 4 days this week"; section for the chosen concept with MasteryMeter and "5 attempts, 1 correct. Most often divides before collecting x terms."; "Recent answers" list ("Q14 · 5x − 4 = 2x + 5" / "Wrong · chose x = 1/3 · graded on Meera's device"; "Word problem 3 · written" / "Provisional mark · confirm before release" with "Review"); note "You see mastery, activity and answers for packs in this workspace. Learners' notes aren't shown to teachers."; footer "Assign extra practice". |
| Loading | Opening Insights | Skeleton card (title and four text lines), after 300 ms. |

**Copy**
- Select labels (accessible names): "Batch", "Pack".
- Section heading "Mastery by concept"; note "Weak concepts are flagged"; "Export".
- RunHint text "Uses the cloud".
- Heatmap caption (screen readers): "Batch 8B mastery by concept. Numbers are mastery levels from 0 to 4."
- Weak column header: alert icon, the concept name, hidden text ", weak".
- Cell names: "<Learner>, <Concept>, <n> <level name>", for example "Arjun Singh, Two-step equations, 1 Introduced"; not-opened cells "<Learner>, <Concept>, not opened".
- Legend: "0 Not started", "1 Introduced", "2 Practising", "3 Secure", "4 Mastered", "– Not opened".
- Drawer status words lead each answer's meta: "Wrong · …", "Provisional mark · …". "Review" on a provisional row opens Marks to confirm (S4.7) at that answer. The drawer names the learner and uses no pronouns ("graded on Meera's device").
- Phone: banner title "2 weak concepts", text "Variables on both sides, Word problems"; hint "Weakest concepts first. Tap a concept to see each learner."; row meta pattern "14 of 20 below Practising".
- Drawer close IconButton "Close".
- Export downloads a CSV of the visible heatmap (learner, concept, level). (new, not on a board)
- "Assign extra practice" opens the Assign dialog (S4.3) with the remedial draft or the current pack preselected. (new, not on a board)

**Keyboard** (heatmap uses the grid pattern)
- The heatmap is one Tab stop (`<table role="grid">`, cells keep `td`/`th`; roving `tabindex` on the cell buttons: one at `0`, all others at `-1`, including not-opened cells). Tab enters on the last focused cell, or the first cell (Arjun Singh, One-step equations).
- Arrow keys move one cell; Home and End go to the first and last cell in the row; Ctrl+Home and Ctrl+End go to the first and last cell in the table. Focus never wraps.
- The Tooltip shows at once on focus; Escape hides it without moving focus.
- Enter or Space on a cell opens the learner drawer for that learner and concept; focus moves to the drawer heading. Escape or Close closes the drawer and returns focus to the same cell.
- On desktop the drawer is not modal: Tab can move between stage and drawer.
- Order on the page: Skip to content, Batch, Pack, banner action, Export, heatmap, then the drawer when open.

**Acceptance criteria**
- [ ] The heatmap is `<table role="grid">` with exactly one cell button at `tabindex="0"`; arrow keys move it (roving tabindex).
- [ ] Each cell button's accessible name is "<Learner>, <Concept>, <n> <level name>" ("Arjun Singh, Two-step equations, 1 Introduced"); not-opened cells read "<Learner>, <Concept>, not opened". Every cell shows its number or "–", so colour is never needed.
- [ ] A concept column shows the weak icon and hidden ", weak" exactly when half or more of the learners who opened the pack (not-opened learners are left out) are below level 2; the Weak concepts stat and the banner use the same count. The card note reads "Weak concepts are flagged".
- [ ] Desktop columns follow pack order; the phone list is sorted weakest first.
- [ ] The heatmap meets the keyboard behaviour above, including Ctrl+Home and Ctrl+End, and Enter opening the drawer.
- [ ] Data shown is limited to progress summaries and submissions; the drawer never shows notes.
- [ ] The drawer's answer rows state their status in text ("Wrong", "Provisional mark") and the drawer contains no pronouns for the learner.
- [ ] The "Marks to confirm" stat counts written test answers in this batch and pack whose mark counts and is not yet confirmed; it matches the Teacher home "Needs you" count for the same tests.
- [ ] The RunHint "Uses the cloud" sits immediately before "Make a remedial pack" in the banner (and above it on phone). No RunBadge shows before or during the job.
- [ ] "Make a remedial pack" starts one cloud job; the finished draft shows a Cloud RunBadge; offline the card shows "Will run when online" and the job runs after reconnect; with the allowance used up it starts nothing and shows the allowance copy.
- [ ] Step status changes are announced politely, one per step; the finished draft is announced once with its RunBadge.
- [ ] "Review and assign to Batch 8B" opens the draft in Pack Builder; nothing is sent to learners until the teacher assigns it. "Discard" removes the draft.
- [ ] The stale-data banner shows the count of learners whose progress summary hasn't been updated since the named day, and is `role="status"`. The staleness threshold is not on a board (see gaps).
- [ ] Container queries: stats sit four across when the stage is 880 px or wider, 2 × 2 below that (as `W4-Insights-Tablet`), and one column below 560 px.
- [ ] Phone shows the concept list, banner without actions, the RunHint and a full-width "Make a remedial pack".
- [ ] Under `pointer: coarse` phone list rows, buttons and heatmap cell buttons are at least 44 px.
- [ ] At 320 px and 400% zoom the heatmap scrolls inside its card and the page does not scroll sideways.
- [ ] Dark theme (`W4-Insights-Dark`): cell digits, legend, banner and drawer text are at least 4.5:1 against their backgrounds, and the cell focus ring is visible against a level-4 cell.
- [ ] Under forced colours every cell keeps its digit or "–", the focused cell shows an outline, the weak icon stays visible and the MasteryMeter segments draw in Highlight.
- [ ] Under reduced motion the drawer appears without sliding and the skeleton does not shimmer.

### S4.5 Test builder

| | |
|---|---|
| Boards | `W4-TestBuilder` |
| Who sees it | Teacher, Admin, Owner |
| Route | `/w/:wid/tests/new` |
| Wave · priority | 4 · Should (from the feature map: Tests and exams) |
| Purpose | Build a test from a pack's question bank by choosing how many questions of each type per concept, set how it's graded, and show where extra time comes from, so the test runs offline on learners' devices. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button badge dropdown-menu popover kbd command tooltip drawer sonner breadcrumb card table field label input checkbox select dialog calendar` · hand-built: StatusBar, phone dock bar |

**Layout regions**
- Desktop: wide stage. Breadcrumb "Tests / New test". Page head: title "Chapter 4 test", subtitle "Linear equations · version 1", ghost "Preview as a learner" (eye icon) and primary "Schedule…". `split-aside`: main (Questions card) and a 280 to 360 px aside (Grading card).
- Questions card: heading "Questions", hint, a Table (Concept, Multiple choice, Short answer, Worked (ink or typed)) with a 64 px right-aligned number field in each cell, then a row with the total "20 questions · about 40 minutes" and ghost "Shuffle questions for each learner".
- Grading card: heading "Grading", explanation, two Checkboxes, then the "Extra time" Select with its hint.
- Tablet: no board. Stage under 880 px: the split becomes one column and the Grading card moves below Questions.
- Phone: no board. Test building is not offered on phone; the Tests list links open on desktop or tablet. (new, not on a board; see gaps)

**Components**: Breadcrumb, Button, Table, TextField (numeric), Checkbox, Select, Card, Dialog (schedule), Toast.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Open with a pack | Rows: "One-step equations" 2/0/0, "Two-step equations" 3/1/1, "Variables on both sides" 3/1/1, "Equations with brackets" 2/1/1, "Word problems" 0/2/1. Total "20 questions · about 40 minutes". Checkboxes checked: "Show results to learners after the window closes"; "Let learners answer by hand with a pen" with sub "Typed answer always available". Extra time "None for this batch · set per learner in Batches". |
| Count over bank | A count is higher than the bank holds | Field error under the cell: "Only 2 in the question bank" (new, not on a board). |
| Empty test | All counts 0 | Total reads "0 questions"; Schedule… shows the field error "Add at least one question." (new, not on a board) |
| Schedule | Schedule… | Dialog "Schedule Chapter 4 test" with Batches (Checkboxes), Opens (date and time), Duration (minutes), confirm "Schedule for <n> learners" (new, not on a board; see gaps). |
| Scheduled | Confirm accepted | Toast "Chapter 4 test scheduled. It downloads to learners' devices before it opens." (new, not on a board). |
| Offline | Schedule while offline | Shared offline Toast. Editing counts still works. |

**Copy**
- Questions hint: "Pick concepts and a mix; questions come from the pack's question bank, so the test works offline."
- Grading text: "Multiple-choice and numeric answers are marked exactly, with no AI. Written and worked answers get a provisional mark on each learner's device, and you confirm every mark that counts before results are released."
- Extra time: label "Extra time"; value on the board "None for this batch · set per learner in Batches"; hint "Learners with extra time see “Your time: 50 minutes (extended)”."
- Number field accessible name: "<Concept> count" (board); should also name the column, for example "Two-step equations, Short answer count" (see gaps).
- Questions table region name: "Questions per concept" (new, not on a board).

**Keyboard**
- Tab order: Skip to content, breadcrumb links, Preview as a learner, Schedule…, the table region, number fields row by row left to right, Shuffle, the two checkboxes, Extra time.
- Up and Down arrows in a number field change it by 1; minimum 0.
- Escape closes the Schedule dialog and returns focus to "Schedule…".

**Acceptance criteria**
- [ ] The total updates as counts change and equals the sum of all cells.
- [ ] Saving writes `tests/{tid}` with `questionIds`, window and duration; questions are drawn only from the chosen pack version's bank, so the test needs no AI to build.
- [ ] "Preview as a learner" opens the test-taking layout (S4.6) in a read-only preview that records nothing.
- [ ] The Grading card text matches the board word for word. Multiple-choice and numeric questions carry an exact answer key and are marked with no AI; written and worked questions carry a rubric for the provisional on-device mark.
- [ ] With "Show results to learners after the window closes" on, results are released only when the window has closed and the teacher has confirmed every written mark that counts (S4.7).
- [ ] "Let learners answer by hand with a pen" only adds the Write option; the typed answer stays available whatever its value.
- [ ] Extra time: the field shows the hint text exactly; a learner given extra time in Batches gets the extended duration on their device, and the test shows "Your time: <n> minutes (extended)" to that learner only (see S4.6).
- [ ] No RunBadge on this screen (no AI runs while building).
- [ ] Offline: counts can be edited; scheduling shows the offline Toast.
- [ ] Container queries: Grading sits beside Questions when the stage is 880 px or wider and below it when narrower.
- [ ] The questions table wrap is focusable with a region name and a sticky header row; at 320 px and 400% zoom the table scrolls inside its wrap and the page does not scroll sideways.
- [ ] Under `pointer: coarse` number fields, checkboxes and buttons are at least 44 px tall.
- [ ] The Schedule dialog is a shadcn (Radix) Dialog; focus starts on its first field and returns to "Schedule…".

### S4.6 Test taking

| | |
|---|---|
| Boards | `W4-TestTaking`, `W4-TestTaking-Phone`, `W4-TestTaking-States` |
| Who sees it | Learner in a batch the test is scheduled for |
| Route | `/w/:wid/tests/:testId/take` (focus layout, no dock) |
| Wave · priority | 4 · Should (from the feature map: Tests and exams; Handwritten answer grading; Ink canvas) |
| Purpose | Let a learner take a timed test fully offline, with answers saved on the device, multiple-choice and numeric answers marked exactly, written answers given a provisional mark on the device, and everything synced to the teacher when online. |
| shadcn/ui | `pnpm dlx shadcn@latest add button badge card item radio-group field textarea toggle-group alert alert-dialog spinner tooltip` · hand-built: test bar (title, sync chip, timer, Exit test), question navigator, InkCanvas; RunBadge is custom `badge` variants; RubricResult is `card` + `item` + `alert` |

**Data and routing**
- The test and its questions download before the window opens. Answers save to IndexedDB as the learner goes.
- Marking after submit: multiple-choice and numeric answers are marked exactly against the answer key, with no AI, on every device. Written, worked and ink answers get a provisional mark against the rubric (task kind `grade`) on the device when it has a local model (Test builder copy). Test answers are never sent to the cloud for marking, so the cloud allowance and Policy "Keep learners' answers on their devices" change nothing on this screen. A device with no local model, which includes every phone (phone web app), saves written answers with no provisional mark, and the teacher marks them.
- The teacher confirms every written mark that counts before results are released (S4.7). The learner sees no score until then.
- Extra time: a learner given extra time (set per learner in Batches) gets the extended duration, synced with the test. The timer, the 5-minute warning and the automatic submit all use the extended duration.
- `tests/{tid}/submissions/{uid}` gets answers, exact marks and provisional marks (each with its grading trace) when online.

**Layout regions**
- Desktop (`W4-TestTaking`): focus layout, no dock. A test bar replaces the StatusBar: the test title "Chapter 4 test" on the left; on the right the sync chip ("Offline"), the timer "18:42" and a small ghost "Exit test". There is no workspace switcher, command bar, ModelStatus or account menu. Centred column, 820 px max. Header: overline "Chapter 4 test" and h1 "Question 7 of 20". Question navigator (`qnav`): a wrapping grid of 44 px buttons, one per question. QuestionCard: overline "Question 7 · short answer · 2 marks", ghost "Flag for review", stem in the reading face, "Your answer" label with a Type / Write segmented control, the answer field, hint "Saved on this device". Footer row: ghost "Previous" and primary "Next".
- Phone (`W4-TestTaking-Phone`): the same test bar, no dock. Overline "Chapter 4 test" and a smaller h1 "Question 7 of 20" (18 px). The navigator grid wraps so all 20 buttons show, then the same QuestionCard and Previous / Next. The test still runs fully offline on a phone. Phones have no local model, so after submitting they use the no-local-model states below.
- Tablet: no board. Desktop layout at full width; the navigator grid wraps to the column width.

**Components**: test bar (screen-specific; uses the StatusBar sync chip), timer, Tag, QuestionCard (test mode), InkCanvas, TextArea, Radio (segmented "Answer with"), Button, Banner, Dialog (Submit, Exit test), RubricResult, RunBadge, Card.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Before the window | Learner opens the test early | Card: "Chapter 4 test", "Opens Friday 21 November, 4:00 pm · 40 minutes · 20 questions", Tag "Downloaded · works offline", disabled "Start test", hint "The Start button turns on at 4:00 pm." |
| Extra time | Learner has extra time | The before-the-window card adds the line "Your time: 50 minutes (extended)" and the timer starts from the extended duration (wording from the Test builder hint; placement new, not on a board). |
| Not downloaded, offline | Window open, test not on the device, no network | Card: "This test isn't on this device yet. Connect to the internet to download it." (new, not on a board). |
| Answering | Window open, started | Desktop and phone layouts above. Navigator: answered questions have a light fill and a small dot in the top right corner; the current one has a primary-coloured edge and `aria-current="step"`; flagged ones show a flag icon in place of the number. |
| Flagged | Flag for review | Button pressed (`aria-pressed="true"`); navigator item shows the flag icon and its name adds ", flagged". |
| Write | Write chosen | InkCanvas replaces the text field; "Type instead" stays in the canvas toolbar. Strokes autosave every 2 s. |
| Time almost up | 5 minutes left | Warning Banner `role="status"`: title "5 minutes left", text "Answers save as you go. The test submits itself at 0:00." |
| Exit test | Exit test | Dialog title "Exit the test?", body "Your answers so far are saved on this device. The timer keeps running while you're away, and the test submits itself at 0:00.", buttons "Keep working" (initial focus) and "Exit test" (new, not on a board). |
| Submit | Next on the last question, or Submit | Dialog title "Submit your test?", body "You answered 19 of 20. Question 4 is flagged. You can't change answers after submitting.", buttons "Keep working" and "Submit test". |
| Time up | Timer reaches 0:00 | Test submits itself with the answers saved so far, then shows the submitted state. No dialog. |
| Marking | After submit, local model ready | Status "Checking against the rubric on this device…" (design-system copy). |
| Submitted offline | Submitted with no network, local model ready | Card: success icon, "Submitted", "Your answers are saved on this device. Multiple-choice answers are marked now. Written answers get a provisional mark here, and your teacher confirms them. Your teacher gets everything when you're back online.", RunBadge "On this device". |
| Submitted online | Submitted with network, local model ready | Same card with text "Your answers are sent to your teacher. Multiple-choice answers are marked now. Written answers get a provisional mark here, and your teacher confirms them." and RunBadge "On this device" (new, not on a board). |
| Submitted, no local model, offline | No local model (every phone) and no network | Card: "Submitted", "Your answers are saved on this device. Multiple-choice answers are marked now. Your teacher marks the written ones. Your teacher gets everything when you're back online." No RunBadge (new, not on a board). |
| Submitted, no local model, online | No local model (every phone) and network | Card: "Submitted", "Your answers are sent to your teacher. Multiple-choice answers are marked now. Your teacher marks the written ones." No RunBadge (new, not on a board). |
| Results released | Window closed, results on, and the teacher has confirmed every written mark that counts | RubricResult: score "34" "out of 40", Tag "Reviewed by your teacher", text "Weakest: word problems. They're in tomorrow's plan." |

**Copy**
- Test bar: title "Chapter 4 test"; sync chip "Offline" (name "Offline. Sync details"); "Exit test".
- Timer accessible name pattern: "<m> minutes <s> seconds left" (board: "18 minutes 42 seconds left").
- Navigator `nav` name "Questions"; item names "Question <n>", plus ", answered" and ", flagged".
- Segmented control name "Answer with"; options "Type", "Write".
- Answer label "Your answer".
- "Previous", "Next". On the last question "Next" reads "Submit test…" (new, not on a board).

**Keyboard**
- Tab order: Skip to content, sync chip, Exit test, navigator (each item a link), Flag for review, Answer with (arrow keys switch Type and Write), the answer field, Previous, Next.
- Ctrl K does nothing while a test is running (no command palette in the test bar).
- In a multiple-choice question the options are a radiogroup with roving tabindex; arrows choose, A to D also choose (QuestionCard card). Enter does not submit the test.
- Tab leaves the text area (never captured). In the ink canvas: P pen, H highlighter, E eraser, L lasso, Ctrl+Z undo, Ctrl+Shift+Z redo.
- Submit and Exit test dialogs: focus starts on "Keep working"; Escape is "Keep working"; focus returns to the button that opened the dialog.

**Acceptance criteria**
- [ ] The test bar replaces the StatusBar: it shows only the test title, the sync chip, the timer and "Exit test"; no workspace switcher, command bar, ModelStatus, account menu or dock is in the DOM.
- [ ] Each layout has exactly one h1 ("Question 7 of 20"), on phone as well as desktop.
- [ ] The navigator is a `qnav` grid whose buttons are at least 44 × 44 px at every width; answered questions show a visible dot as well as the fill, so answered is not shown by fill alone; all 20 questions are reachable without sideways scroll at 320 px.
- [ ] "Exit test" opens the Exit dialog as a shadcn (Radix) AlertDialog with initial focus on "Keep working"; Escape keeps working; confirming leaves to `/w/:wid/today` with answers saved; reopening the test before 0:00 resumes it with the timer still counting.
- [ ] The Submit dialog is a shadcn (Radix) AlertDialog with initial focus on "Keep working".
- [ ] With the network off from download onward, the learner can start (within the window), answer, flag, submit and see the submitted state.
- [ ] Every answer change is saved locally within 2 s and survives a reload; the hint reads "Saved on this device".
- [ ] The timer counts down from the test duration, uses tabular numerals, has `role="timer"`, and does not announce every second; the 5-minute banner is announced once.
- [ ] Extra time: for a learner with extra time, the before-the-window card reads "Your time: <n> minutes (extended)", the timer starts from the extended duration, the 5-minute banner shows 5 minutes before the extended end, and the test submits itself only at the extended 0:00. Learners without extra time see no "(extended)" text.
- [ ] At 0:00 the test submits itself without a dialog.
- [ ] Multiple-choice and numeric answers are marked exactly with no AI call, on every device and offline. With a local model, written and ink answers get a provisional mark on the device and the submitted card shows the "On this device" RunBadge, announced once in the polite live region.
- [ ] No test answer is sent to the cloud for marking, online or offline, whatever the Policy settings or the allowance (check the network log).
- [ ] With no local model (emulate by disabling the on-device API, and on every phone): written answers are saved with no provisional mark, the no-local-model submitted copy shows, and the card has no RunBadge.
- [ ] Taking and submitting the test is never blocked by the cloud allowance.
- [ ] The submitted card shows no score. Results show only after the window closes, results are on, and the teacher has confirmed every written mark that counts.
- [ ] Exact marks, provisional marks and their grading traces reach `submissions/{uid}` on reconnect.
- [ ] Write always has the typed alternative one press away; switching between Type and Write keeps both answers until submit, and the visible one is submitted.
- [ ] Under `pointer: coarse` the Exit test button, Flag for review, Type and Write, Previous and Next are at least 44 px.
- [ ] At 320 px and 400% zoom the test bar, question, answer field and buttons reflow with no sideways scroll.
- [ ] Under forced colours the current navigator item, the answered dot and the checked Type or Write option stay visible.
- [ ] Reduced motion removes the panel and dialog transitions.

### S4.7 Marks to confirm

| | |
|---|---|
| Boards | `W4-TestReview` |
| Who sees it | Teacher of the batches the answers come from, Admin, Owner |
| Route | `/w/:wid/tests/:testId/review` |
| Wave · priority | 4 · Should (from the feature map: Tests and exams; Low-confidence cloud regrade) |
| Purpose | Let the teacher confirm every written mark that counts before results are released, with the provisional mark from the learner's device shown when there is one, and optionally ask the cloud to read hard handwriting. Multiple-choice and numeric answers are already marked exactly and are not listed. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button badge dropdown-menu popover kbd command tooltip drawer sonner breadcrumb toggle-group item card alert input-group textarea spinner empty` · hand-built: StatusBar, phone dock bar, InkCanvas (read-only), DictationField; RunBadge is custom `badge` variants |

**Layout regions**
- Desktop: wide stage. Breadcrumb "Tests / Chapter 4 test / Review". Page head: title "Marks to confirm", subtitle "Written answers with a provisional mark from the learner's device. Confirm each one before results are released; multiple-choice answers are already marked." Under the head, a segmented filter "Show" with "All 6", "Tests 4" (selected) and "Practice 2". Then `split-side`: List of answers (learner name, meta "Q7 · Taxi fare"; current row `aria-current="true"` with the selected fill), and the review area.
- Review area: QuestionCard in read-only form: overline "Q7 · 2 marks · answered by hand", stem, the learner's ink page (`role="img"`, name "Meera's handwritten answer"), and an inset card "Device read: 40 + 12k = 196 · k = 1? (second digit unclear)" (the bracketed part muted). Below, the rubric section: overline "Suggested grade" with the grade "1 of 2" under it and the "On this device" RunBadge beside it, caution row, "Your mark" segmented control (0, 1, 2, none selected) with the hint "Press 0, 1 or 2", "Feedback to Meera (optional)" with a mic, then "Ask the cloud to read it" followed by the RunHint "Uses the cloud" on the left and primary "Save and next" on the right.
- Tablet: no board. Stage under 880 px: the split becomes one column, list above the review area.
- Phone: no board. Reflows to one column by the shared rules; confirming marks on phone is not designed (see gaps).

**Components**: Breadcrumb, Radio (segmented "Show" and "Marks"), List, QuestionCard (read-only), InkCanvas (read-only, Disabled state), Card (inset), RubricResult, RunBadge, RunHint, DictationField, Button, EmptyState, Toast.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Marks left to confirm | As above. Suggested grade "1 of 2" with RunBadge "On this device". Caution row: "Provisional mark from the learner's device. The final number is hard to read, so check it before you confirm." The marks control starts with nothing selected. |
| No provisional mark | The learner's device had no local model (every phone) | The "Suggested grade" block and its RunBadge are not shown; the caution row reads "No provisional mark. This learner's device couldn't mark written answers, so pick the mark yourself." (new, not on a board). |
| Filter | A "Show" option chosen | The list shows all answers ("All 6"), test answers ("Tests 4") or answers learners sent from practice ("Practice 2"); counts are the number left in each source. |
| No mark picked | Save and next with no mark selected | Field error under the marks control: "Pick a mark first." (new, not on a board). |
| Typed answer | Answer was typed | The learner's text replaces the ink page and the "Device read" card; overline ends "answered by typing" (new, not on a board). |
| Asking the cloud | Ask the cloud to read it | Button loading "Asking the cloud…"; when done the "Device read" card is replaced by "Cloud read: <text>" with a Cloud RunBadge (new wording for the result label, not on a board). |
| Cloud read queued | Pressed while offline | RunBadge "Will run when online" next to the button and "You're offline. This will run when you're back online." (design-system copy). |
| Cloud checks off | Policy "Allow cloud checks of unsure grades" is off (it is on by default, and turns off while answers stay on devices) | Button stays; pressing it shows the inline hint "Cloud checks are turned off in Policy." and nothing is sent (new, not on a board). |
| Allowance reached | Cloud allowance used up | Pressing the button shows "Your workspace has used this month's cloud allowance. On-device tutoring still works." (design-system copy). No allowance figure is shown. |
| Saved | Save and next | The mark is confirmed; the answer leaves the list; the next one opens; filter counts update. Polite announcement "Mark confirmed. 3 left." (new, not on a board). |
| All done | Last mark confirmed | EmptyState: title "All marks confirmed", text "Learners see their results when the test window closes.", primary "Back to Tests" (new, not on a board). |
| Nothing to confirm | No written answers left to confirm | Same EmptyState with title "Nothing to confirm" (new, not on a board). |

**Copy**
- Filter name "Show"; options "All <n>", "Tests <n>", "Practice <n>".
- Suggested grade: overline "Suggested grade", value "<n> of <max>".
- Marks control name "Marks"; label "Your mark"; hint "Press 0, 1 or 2".
- Feedback label "Feedback to <first name>" with "(optional)"; sample value "Correct, 13 km. Write your final digit more clearly."; mic name "Dictate".
- "Ask the cloud to read it" with the RunHint "Uses the cloud", "Save and next".
- Breadcrumb last item "Review" (board).

**Keyboard**
- Tab order: Skip to content, breadcrumb, Show (one stop, arrows change), list rows, ink page (focusable image for its name), marks (one stop, arrows change), feedback field, mic, Ask the cloud to read it, Save and next.
- 0, 1 and 2 set the mark when focus is not in a text field (board hint "Press 0, 1 or 2").
- Ctrl+Enter in the feedback field runs "Save and next" (new, not on a board).
- After saving, focus moves to the next answer's overline heading.

**Acceptance criteria**
- [ ] Every written or worked test answer whose mark counts is listed until the teacher confirms it, whether or not it has a provisional mark; answers learners sent from practice are listed under "Practice". Multiple-choice and numeric answers are never listed.
- [ ] No "device wasn't sure", "flagged" or "answers to review" wording appears on the screen.
- [ ] The provisional mark is printed as text ("1 of 2") beside the "On this device" RunBadge, from the grading trace synced with the submission; when the learner's device had no local model, no suggested grade or RunBadge shows. A teacher's cloud read carries "Cloud"; a queued read carries "Will run when online".
- [ ] "Ask the cloud to read it" has the RunHint "Uses the cloud" next to it before it runs.
- [ ] The marks control is a radiogroup with no option checked on open; pressing 0, 1 or 2 outside a text field checks that mark; Save and next with no mark shows "Pick a mark first." and saves nothing.
- [ ] The "Show" filter is a radiogroup; its counts match the list.
- [ ] The device-read line reads "Device read: 40 + 12k = 196 · k = 1? (second digit unclear)" on the board's sample.
- [ ] "Ask the cloud to read it" sends only this one answer image, only when Policy allows cloud checks, and counts against the cloud allowance.
- [ ] "Save and next" writes the teacher's confirmed mark and feedback to the submission's teacher review; the learner later sees "Reviewed by your teacher". A provisional mark never counts until the teacher confirms it.
- [ ] Results become visible to learners only when the window has closed, the test's results setting is on, and every written mark that counts in the test is confirmed.
- [ ] Dictation in feedback follows DictationField (transcribed in the cloud, so it needs a connection); typing always works.
- [ ] Offline: marks save to the Firestore cache and sync later; the cloud read queues.
- [ ] Container queries: the list sits beside the review area when the stage is 880 px or wider and above it when narrower.
- [ ] Under `pointer: coarse` each mark, each filter option, list rows and buttons are at least 44 px.
- [ ] At 320 px and 400% zoom the page has no sideways scroll.
- [ ] Under forced colours the selected mark, the selected filter option and the current list row are outlined.

**Build notes for S4.5 to S4.7 (first version, MD-290)**
- Built: the builder (pack, title, counts per concept and kind with "Choose for me", Schedule dialog with batches, window, duration, results setting), the Tests list, the learner's test taking as a focus layout (no shell), exact marking in code, provisional marking on the device only (Kernel `grade` with `privacy: "device-only"`), the local attempt store, sync of the submission when online, the "Marks to confirm" queue, and results after release. Learners reach tests from "From your teacher" on Today.
- Test questions come from the chosen pack version the learners already download; `tests/{tid}` stores `packId`, `version`, `batchIds`, `questionIds`, the window, `durationMinutes` and `showResults`. A submission is written once by the learner; staff add only `review` and `reviewedAt`. Exact marks are recomputed from the answers wherever a score is shown; a stored mark is never trusted for them.
- Not built yet: the Write (ink) answer mode and the cloud re-read of handwriting, per-learner extra time, "Preview as a learner", shuffle, the "Practice" source in the review queue, and a phone layout for the builder. Marks are whole numbers from 0 to the question's rubric total.

### S4.8 Usage and savings

| | |
|---|---|
| Boards | `W4-Usage`, `W4-Usage-Phone`, `W4-Usage-States` |
| Who sees it | Owner, Admin |
| Route | `/w/:wid/usage`. The Hybrid Lab (`/w/:wid/usage/lab`, specified with `W7-Lab`) is reached only from the "How this was measured" link; Usage has no tabs. |
| Wave · priority | 4 · Must (from the feature map: Cost and savings meter) |
| Purpose | Show the estimated saving against cloud-only, how many cloud tasks ran and what share ran on devices, how fast answers start on each, and how much of the advisory cloud allowance is used. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button badge dropdown-menu popover kbd command tooltip drawer sonner select card chart progress table alert skeleton` · hand-built: StatusBar, phone dock bar |

**Data and rules**
- The unit is cloud tasks plus the share that ran on devices. Counts come from Kernel traces rolled up into `users/{uid}/usage/{yyyymmdd}` and `workspaces/{wid}/usageByUser/{uid_yyyymm}`. The saving comes from the cost model applied to trace token estimates. `[est.]` placeholders are values from the cost model.
- Money figures appear only to Owners and Admins (the only roles that open Usage), always marked `[est.]`. They are estimates from the cost model, not a bill. The subtitle ends "estimated from task traces", the saving stat starts with "Estimated", and the footnote says so.
- Measured speed is measured, not estimated: median and 90th-percentile time to first word for on-device and cloud answers, from Firebase Performance Monitoring traces recorded on learners' devices. The target is 3 seconds or less on a capable device (board note).
- The allowance is advisory: when it's used up, cloud features pause and on-device tutoring keeps working. It is not a billing cap.
- The allowance meter is neutral (default progress tone) below the Policy "Tell me at" level (80% by default), warning at or above it, and danger at 100%, when cloud features pause (only the neutral meter is on a board).

**Layout regions**
- Desktop: wide stage. Page head: title "Usage and savings", subtitle "Bright Path Coaching · November so far · estimated from task traces", Select "Period" ("This month", 180 px) and "Export" (download icon). No tabs. Stat row (`grid-4`): the lead stat "Estimated saving vs cloud-only" spans 2 columns, then "AI tasks run on devices" and "Cloud tasks". Full-width "Measured speed" card below the chart row, with the on-device share beside the two speeds (`grid-3`), then a row with the note on the left and the link "How this was measured" on the right. `split` 2 : 1: chart card "Where AI tasks ran, by day" (legend On devices / Cloud, stacked bars, "Show as a table" link) and "Cloud allowance" card. Full-width "By feature" Table with footnote.
- Tablet: no board. Stage under 880 px: the stats go two across with the lead stat on its own full row; chart and allowance stack.
- Phone (`W4-Usage-Phone`): title "Usage and savings", meta "November so far · estimates", two Stat cards ("On devices" "86%", "Cloud tasks" "590"), "Cloud allowance" card with the bar and "72% used" / "Resets 1 Dec". Nothing else.

**Components**: Select, Button, Stat, Card, chart (stacked bars in the device and cloud colours), Link, Progress, Table, Banner, Skeleton.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Data present | Stats: "Estimated saving vs cloud-only" "[est.]" note "If every task had run in the cloud · from the cost model" (lead, 2 columns); "AI tasks run on devices" "86%" note "3,620 of 4,210 tasks"; "Cloud tasks" "590" note "Pack builds 41% · worked solutions 33%". Allowance: neutral bar, "72% used", "Resets 1 December", "Change limit". |
| Measured speed | Data present | Card "Measured speed" with "Performance Monitoring · last 7 days"; three stats: "Share run on devices" "86%" "of AI tasks this month"; "First words, on this device" "[p50]" "Median; slowest 10%: [p90]"; "First words, cloud" "[p50]" "Median; slowest 10%: [p90]"; note "Time from asking to the first word on screen, measured on learners' devices. Device speed depends on the hardware. Target: 3 seconds or less on a capable device."; link "How this was measured". Footnote under By feature: "Counts are cloud tasks plus the share that ran on devices. Money figures, marked [est.], are estimates from the cost model, not a bill, and only owners and admins see them. Speeds are measured by Performance Monitoring. Sample data." |
| Measured speed, too few answers | Fewer timed answers than the minimum sample for a route | That value shows "–" with note "Not enough answers yet" (new, not on a board; minimum sample is a gap). |
| Approaching the limit | Allowance use reaches the Policy alert level (80% on the board) | Warning Banner at the top of the stage: title "80% of this month's cloud allowance is used", text "At this rate, it runs out around 26 November (estimated). Pack builds use the most.", action "Change limit". The meter turns to the warning tone. |
| Limit reached | 100% used | Warning Banner: title "This month's cloud allowance is used up", text "Worked solutions, pack builds and research are paused until 1 December. Learners with offline tutoring set up still get hints, explanations and grading on their devices.", action "Change limit". The meter turns to the danger tone. |
| Not enough data | New workspace | Each Stat shows value "–" and note "Not enough activity yet". |
| Table view | Show as a table | The chart is replaced by a Table (Day, On devices, Cloud) and the link reads "Show as a chart" (new, not on a board). |
| Loading | Opening | Skeleton stats, chart block and 5 table rows. |
| Offline | No network | Last synced figures from cache with the StatusBar "Offline"; Export still works. |

**Copy**
- Measured speed link: "How this was measured", to `/w/:wid/usage/lab`. The Lab page has a "Back to Usage" link (specified with `W7-Lab`).
- Chart heading "Where AI tasks ran, by day"; legend "On devices", "Cloud"; chart accessible name generated from data, as the board: "Stacked bars of tasks per day for 20 days. On-device tasks are most of each day."
- Measured speed: values are seconds with one decimal ("2.9 s"); empty value "–" with "Not enough answers yet" (new, not on a board).
- Allowance heading "Cloud allowance"; text "Advisory monthly limit set in Policy. When it's used up, cloud features pause and on-device tutoring keeps working."; bar name "Cloud allowance used".
- "By feature" headers: "Feature", "On devices", "Cloud", "Share on devices". Rows: "Grading written answers", "Hints (Snap & Solve)", "Explanations", "Daily plans", "Worked solutions", "Pack builds". Table region name "By feature" (new, not on a board).
- Footnote: "Counts are cloud tasks plus the share that ran on devices. Money figures, marked [est.], are estimates from the cost model, not a bill, and only owners and admins see them. Speeds are measured by Performance Monitoring. Sample data." Drop "Sample data." when showing real data.
- Period options: "This month", "Last month" (new, not on a board).
- Export downloads a CSV of the By feature table and daily counts for the period (new, not on a board).

**Keyboard**
- Tab order: Skip to content, Period, Export, (banner action when shown), Show as a table, Change limit, How this was measured, the By feature table region.
- "How this was measured" is a link; Enter opens the Lab and focus moves to its h1.
- "Change limit" (card and banners) goes to `/w/:wid/policy` and focuses the "Monthly cloud allowance" field.

**Acceptance criteria**
- [ ] Usage has no tablist and no "Overview" or "Hybrid Lab" tab. The only way to the Lab from Usage is the "How this was measured" link under Measured speed.
- [ ] Usage opens only for Owners and Admins; a Teacher who opens `/w/:wid/usage` sees no figures and is sent to `/w/:wid/home` (new, not on a board). Teachers see no allowance or money figure anywhere.
- [ ] Measured speed's note includes "Target: 3 seconds or less on a capable device." No 1.5 s target appears.
- [ ] The lead stat is "Estimated saving vs cloud-only" and spans 2 columns; there is no separate cost stat. When the stat grid is one column, the lead stat spans that one column and causes no sideways scroll.
- [ ] Every money figure is labelled "Estimated" or marked `[est.]`, and every count sits under the "estimated from task traces" subtitle or the phone "estimates" line; no figure is shown as exact cost. Counts are in tasks, never in money.
- [ ] `[est.]` stats render the cost model's value for the period, formatted in the workspace currency; they never render the bracket text in production.
- [ ] Measured speed shows the median first-word time for on-device and for cloud answers over the selected period, read from Firebase Performance Monitoring; it is labelled measured, not estimated, and shows "–" with "Not enough answers yet" below the minimum sample. The chart and Measured speed are built with the shadcn `chart` component; values are never shown by colour alone.
- [ ] The allowance bar has `role="progressbar"`, `aria-valuenow`, and the visible "<n>% used"; it is neutral below the alert level, warning at or above it, danger at 100%.
- [ ] The approaching banner appears at the Policy "Tell me at" level; the limit-reached banner appears at 100%, names what is paused and when it resumes, and says learners with offline tutoring set up still get help on their devices. Both banners' "Change limit" goes to Policy.
- [ ] With the limit reached, cloud features across the workspace show the allowance-reached copy and on-device features keep working (Kernel rule 7).
- [ ] The chart has a table alternative reachable by keyboard; colours are never the only cue (legend text and table).
- [ ] No RunBadge on this screen (it reports on AI; it shows no AI result).
- [ ] Container queries: at 880 px of stage or wider the stats sit in one row (lead spanning 2 of 4 columns); below that they sit two across with the lead on its own row; below 560 px one column. Chart and allowance stack below 880 px.
- [ ] The By feature wrap is focusable with a region name and a sticky header row; it uses `table--stack` with `data-label` on each cell and stacks when its wrap is under 520 px.
- [ ] Phone shows only the two stats and the allowance card.
- [ ] Under `pointer: coarse` Period, Export, Show as a table, Change limit and How this was measured are at least 44 px.
- [ ] At 320 px and 400% zoom the page has no sideways scroll.
- [ ] Under forced colours the allowance bar and the share bars draw in Highlight.

### S4.9 Members and invites

| | |
|---|---|
| Boards | `W4-Members`, `W4-Members-Phone`, `W4-Invite`, `W4-Members-States` |
| Who sees it | Owner, Admin |
| Route | `/w/:wid/members`; invite dialog `?invite=1` |
| Wave · priority | 4 · Must (from the feature map: Invites and roles; Organisation, plans and seats) |
| Purpose | See everyone in the workspace, change roles, remove members, and invite teachers by email. Learners join with batch invite links and QR codes instead. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button badge dropdown-menu popover kbd command tooltip drawer sonner tabs field label input table select avatar item dialog alert-dialog textarea alert empty skeleton` · hand-built: StatusBar, phone dock bar |

**Layout regions**
- Desktop: wide stage. Page head: title "Members", subtitle "Bright Path Coaching · 64 of 80 seats used", primary "Invite teachers" (plus icon). Row: Tabs (Everyone, Teachers, Learners, Invites, with counts) on the left, search field (260 px) on the right. Table: Name (avatar and name), Role (inline Select, 140 px), Batches, Last active, actions.
- Invite dialog: 520 px Dialog: Email addresses (TextArea), Role and Batches side by side, note, footer.
- Tablet: no board. Same, table scrolling inside its focusable wrap.
- Phone (`W4-Members-Phone`): owner phone dock (Members current). h1 "Members", meta "64 of 80 seats used", full-width primary "Invite teachers" (plus icon), search field, List of members: avatar, name, meta with role and batches ("Teacher · 8A, 8B"), and an actions IconButton on every row except the owner's. Role change and removal come from the row's actions Sheet; the invite dialog becomes a Sheet. (Sheets are new, not on a board.)

**Components**: Tabs (in-page), TextField (search), Table, Select, IconButton, Popover (row menu), Dialog, TextArea, Banner, Toast, EmptyState, List (phone), Sheet (phone).

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Members present | Rows: "Neha Iyer" Owner (role select disabled, no actions), "Riya Kapoor" Teacher "8A, 8B" "Today", "Vikram Shah" Teacher "9A" "Yesterday", "Arjun Singh" Learner "8B" "Today", "Meera Fernandes" Learner "8B" "Yesterday". Phone list metas: "Owner", "Teacher · 8A, 8B", "Teacher · 9A", "Learner · 8B", "Learner · 8B". |
| Invite dialog | Invite teachers | Title "Invite teachers". Email addresses "vikram@brightpath.example, anita@brightpath.example", hint "Separate with commas. Each person gets a sign-in link." Role "Teacher". Batches (optional) "Batch 9A". Note "Learners join with a batch invite link instead. Find the links in Batches." (new, not on a board; `W4-Invite` still reads "Learners join with a batch invite link or QR code instead. Find them in Batches.", which decision 13 retires). Buttons "Cancel", "Send 2 invites". |
| Bad email | An address isn't valid | Field error "Check this address: <text>" (new, not on a board). |
| Invite sent | After Send | Toast `role="status"` with mail icon: "2 invites sent. They expire in 7 days." |
| Seats full | Invite past the seat count | Warning Banner (on the page, and inside the dialog when it would go past): title "All 80 seats are used", text "Remove inactive members or change plan to invite more." |
| Role changed | A role Select changes | Toast "Riya Kapoor is now Admin." with "Undo" (new, not on a board). |
| Remove member | Actions › Remove | Dialog title "Remove Meera Fernandes?", body "Meera loses access to Bright Path Coaching packs at the next sync. Meera's own notes stay with Meera. Progress summaries stay here for your records.", buttons "Cancel" (initial focus) and danger "Remove Meera". |
| Removed | Remove confirmed | Toast "Meera Fernandes removed." (new, not on a board). |
| No search results | Search matches no one | "No members match '<query>'." with "Clear search" (new, not on a board). |
| Invites tab | Invites selected | Table of pending invites: Email, Role, Sent, Expires, actions "Resend" and "Cancel invite" (new, not on a board; see gaps). |
| Loading | Opening | 5 skeleton rows. |

**Copy**
- Tabs "Everyone", "Teachers", "Learners", "Invites" with counts.
- Search: accessible name "Search members", placeholder "Search by name or email".
- Table headers "Name", "Role", "Batches", "Last active", hidden "Actions". Role select name "Role for <name>". Row action name "Actions for <name>". Menu item "Remove". Table region name "Members" (new, not on a board).
- Role options: "Admin", "Teacher", "Learner". "Owner" shows only on the owner's row.
- Invite confirm pattern: "Send <n> invites" ("Send 1 invite" for one).
- Remove dialog body names the person by first name and uses no pronouns.

**Keyboard**
- Tab order: Skip to content, Invite teachers, tablist (one stop; arrows move; Home and End), search, the table region, then per row: role select, actions button. Phone: Invite teachers, search, then each row's actions button.
- Actions menu follows the menu pattern: Enter or Down opens, arrows move, Escape closes and returns focus to the button.
- Remove dialog: focus starts on "Cancel"; Escape cancels; focus returns to the row's actions button.
- Invite dialog: focus starts on Email addresses; Escape cancels; focus returns to "Invite teachers".

**Acceptance criteria**
- [ ] Each invite creates an `invites/{code}` document with a 128-bit random code, role, optional batches, `expiresAt`, `maxUses: 1`, and sends an email sign-in link carrying the code. The code is never shown or typed as text.
- [ ] Each member has exactly one role. A member made Admin sees the teacher apps, a divider, then the admin apps after the change takes effect; no member ever sees the admin apps on their own.
- [ ] The confirm label counts valid, distinct addresses.
- [ ] Inviting past the seat count is blocked with the seats-full banner; nothing is sent.
- [ ] The owner's role cannot be changed and the owner has no actions menu, on desktop and phone.
- [ ] Remove opens a shadcn (Radix) AlertDialog with initial focus on "Cancel"; its body uses no pronouns; confirming deletes the member document; the person loses access on next sync; their notes are untouched; their progress summaries stay.
- [ ] Role changes are written to `members/{uid}.role` and take effect through security rules on the member's next request.
- [ ] Offline: role changes, removal and invites show the shared offline Toast and change nothing.
- [ ] Toasts never take focus; the Undo action is reachable by keyboard.
- [ ] Phone (`W4-Members-Phone`) shows the list with name, role and batches, and the full-width "Invite teachers".
- [ ] The members table wrap is focusable with a region name and a sticky header row; at 320 px and 400% zoom it scrolls inside its wrap and the page does not scroll sideways.
- [ ] Under `pointer: coarse` role selects, tabs, search, row action buttons and dialog buttons are at least 44 px.
- [ ] Under forced colours the selected tab is outlined and the danger button keeps a visible border.
- [ ] No RunBadge on this screen.

### S4.10 Policy

| | |
|---|---|
| Boards | `W4-Policy` |
| Who sees it | Owner, Admin |
| Route | `/w/:wid/policy` |
| Wave · priority | 4 · Must (from the feature map: AI budget and privacy policy) |
| Purpose | Set the workspace's advisory cloud allowance, what may leave learners' devices, which AI features are on, and whether packs can be shared by link. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button badge dropdown-menu popover kbd command tooltip drawer sonner card field label input select switch spinner` · hand-built: StatusBar, phone dock bar, always-on row (lucide `Lock` icon and text) |

**Data and rules**
- Stored in `workspaces/{wid}.policy`; devices apply it on their next sync. "Keep learners' answers on their devices" (off by default) sets grading tasks to `privacy: device-only` (Kernel rule 2). With it off, grading runs on the device when it can, otherwise in the cloud. "Allow cloud checks of unsure grades" (on by default) lets learners and teachers send a low-confidence grade to the cloud. Test answers are never marked in the cloud whatever these switches say (S4.6). The allowance drives Kernel rule 7.
- The allowance is a count: "[N] cloud tasks a month". No money is shown on Policy. Use is tracked as cloud tasks plus the share that ran on devices (Usage).
- At the "Tell me at" level (80% by default) Owners and Admins get the warning on Usage; at 100% cloud features pause. On-device tutoring always keeps working when the allowance is used up. This is not a setting: the row is static text with a lock icon.
- `[N]` is decided later; the field shows the stored value, or is empty with no default until it's decided.
- "Allow sharing packs by link" (off by default). While it is off, the Pack Builder publish dialog shows "Anyone with the link" disabled with "Turned off for this workspace. An owner can allow it in Policy." While it is on, teachers can publish a pack to anyone with the link, and each person who opens it gets their own copy.
- Switches save immediately (Switch card): thumb spinner while saving, revert with a Toast if it fails.

**Layout regions**
- Desktop: standard stage (960 px). Page head: title "Policy", subtitle "Rules for AI in Bright Path Coaching. Changes apply on each device's next sync." Three cards stacked: "Cloud allowance", "Privacy", "Features".
- Cloud allowance: `grid-2`: "Monthly cloud allowance" field (160 px input plus "cloud tasks a month") with hint; "Tell me at" Select. Then the always-on row: lock icon and text, no control.
- Privacy: two switches and a note.
- Features: six switch rows with the switch on the right, "Allow sharing packs by link" first.
- Tablet: no board. Same; the allowance columns stack when the stage is under 560 px.
- Phone: no board. One column; switch rows keep label left, switch right. (new, not on a board)

**Components**: TextField (numeric), Select, Switch, Card, Toast.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Open | Allowance "[N]" "cloud tasks a month"; Tell me at "80% used"; always-on row "When it's used up, on-device tutoring keeps working" with lock icon. Privacy: "Keep learners' answers on their devices" off; "Allow cloud checks of unsure grades" on. Features: "Allow sharing packs by link" off, "Worked solutions in Snap & Solve" on, "Research with citations" off, "Voice viva" off, "Audio lessons" on, "Handwritten answers" on. |
| Answers kept on devices | "Keep learners' answers on their devices" turned on | "Allow cloud checks of unsure grades" turns off and is disabled; its sub line already says "Turns off while answers stay on devices." Turning the first switch off again enables the second and restores its previous value (spec decision). |
| Allowance saved | Allowance field changed and left (blur or Enter) | Toast "Policy saved. Devices pick it up on their next sync." (new, not on a board). |
| Save failed | Write rejected | Switch reverts; Toast `role="alert"`: "Couldn't save that setting. Check your connection and try again." (Toast card copy). |
| Offline | Change while offline | Shared offline Toast; the control reverts. |

**Copy**
- Allowance hint: "Advisory: the app pauses cloud features when it's reached. It is not a billing cap."
- Always-on row: "When it's used up, on-device tutoring keeps working" with sub line "Learners whose devices can't tutor offline lose cloud tutoring until the allowance resets or you raise it." The lock icon is decorative.
- Keep answers sub line: "Off by default. When on, answers are graded only on devices, and devices without a local model save answers for a teacher to mark."
- Cloud checks sub line: "When a device isn't sure about a grade, learners can ask the cloud to check it. Turns off while answers stay on devices."
- Privacy note: "Study material isn't treated as private: packs live in the cloud so they can sync. Original files stay on the uploader's device."
- Allowance unit: "cloud tasks a month".
- Sharing switch: "Allow sharing packs by link" with sub line "Off by default. When on, teachers can publish a pack to anyone with the link; they get their own copy."
- Feature sub lines: "Cloud", "Cloud", "Cloud, online only", "Built with packs", "On devices".
- "Tell me at" options: only "80% used" is on the board and it is the confirmed default; the other options are not designed (see gaps). Build the Select from a config list so options can be added without a layout change.

**Keyboard**
- Tab order follows the cards top to bottom: Skip to content, allowance field, Tell me at, the two privacy switches, the six feature switches (sharing first). The always-on row is text and takes no Tab stop. Space toggles a switch. Enter in the allowance field saves it.

**Acceptance criteria**
- [ ] Every switch saves on change with no Save button, shows the saving spinner, and reverts with the error Toast on failure.
- [ ] The always-on row is static text with a lock icon: no switch, checkbox or focusable control, and its text is read in order by screen readers.
- [ ] Defaults on a new workspace: "Keep learners' answers on their devices" (device-only grading) off, "Allow cloud checks of unsure grades" on, "Allow sharing packs by link" off, "Tell me at" "80% used".
- [ ] With "Allow sharing packs by link" off, the publish dialog's "Anyone with the link" option is disabled with "Turned off for this workspace. An owner can allow it in Policy."; turning it on enables that option after the teacher's next sync, and a person who opens a shared link gets their own copy.
- [ ] While "Keep learners' answers on their devices" is on, "Allow cloud checks of unsure grades" is off and disabled; turning the first off enables the second and restores its previous value.
- [ ] With answers kept on devices, no grading task leaves a learner's device (Kernel rule 2); devices with no local model save written answers for the teacher.
- [ ] Turning a feature off hides or disables that feature for every member after their next sync.
- [ ] The allowance field reads as a count with the unit "cloud tasks a month" and the hint says it is advisory; no currency or money figure appears on Policy; the field shows no default until `[N]` is decided.
- [ ] At the "Tell me at" level the Usage warning banner shows; at 100% cloud features pause and on-device tutoring keeps working.
- [ ] Offline: controls revert and show the offline Toast.
- [ ] Under `pointer: coarse` switch rows and the allowance field are at least 44 px tall.
- [ ] At 320 px and 400% zoom the allowance columns stack and nothing scrolls sideways.
- [ ] Under forced colours each switch's on and off states are distinguishable without colour.
- [ ] No RunBadge on this screen.

### S4.11 Plan

| | |
|---|---|
| Boards | `W4-Plan` |
| Who sees it | Owner, Admin |
| Route | `/w/:wid/plan` |
| Wave · priority | 4 · Must (from the feature map: Organisation, plans and seats). Key screen only; billing is undecided. |
| Purpose | Show the workspace's current plan and seat use, and state that billing isn't set up in this version. |
| shadcn/ui | `pnpm dlx shadcn@latest add sidebar button badge dropdown-menu popover kbd command tooltip drawer sonner card progress` · hand-built: StatusBar, phone dock bar |

**Layout regions**
- Desktop: standard stage. Page head: title "Plan", subtitle "Bright Path Coaching". Card 1: overline "Current plan", plan name (h2), price line, primary "Change plan" on the right; below, "Seats" with "64 of 80 used" and a Progress bar. Card 2: heading "Billing" and the note.
- Tablet and phone: no board. Cards stack; "Change plan" moves under the price line. (new, not on a board)

**Components**: Card, Button, Progress, Toast.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Default | Open | "Current plan", "[PLAN NAME]", "[PRICE] per active seat per month", "Change plan", "Seats", "64 of 80 used", Billing: "Billing isn't available yet." |
| Change plan pressed | Change plan | Toast "Plan changes aren't available in this version." (new, not on a board; see gaps). |

**Copy**
- Seats bar accessible name "Seats used".

**Keyboard**
- Tab reaches Skip to content, then "Change plan" only (beyond the shell).

**Acceptance criteria**
- [ ] `[PLAN NAME]` and `[PRICE]` render as those placeholders until billing is decided; no price, currency or plan name is hard-coded.
- [ ] The seats bar has `role="progressbar"`, `aria-valuenow` equal to the used share, and the visible "<used> of <total> used" (the board's bar has no role yet).
- [ ] No payment form, card field or checkout appears anywhere on this screen.
- [ ] Works offline from cache; no RunBadge.
- [ ] On a 1366 × 768 window the owner dock is dense and fits without scrolling.
- [ ] Under `pointer: coarse` "Change plan" is at least 44 px.
- [ ] 320 px reflow and 400% zoom without sideways scroll; under forced colours the seats bar draws in Highlight.

## Wave 5 · Natural input

### S5.1 Ink canvas answer

| | |
|---|---|
| Boards | `W5-Ink`, `W5-Ink-Read`, `W5-Ink-Graded`, `W5-Ink-Phone`, `W5-Ink-States` |
| Who sees it | Learner (any workspace). Teachers get the same canvas where they draw (sketch to clean diagram, wave 6). |
| Route | `/w/:wid/packs/:packId/practice/:setId?` (a practice question whose answer type allows working). Tests use the same canvas on `/w/:wid/tests/:testId/take`. |
| Wave · priority | 5 · Should (from the feature map: Ink canvas: write and draw with stylus, finger or mouse; Handwritten answer grading). Diagram labelling questions: Could. Sketch to clean diagram: Could, wave 6. |
| Purpose | The learner writes their working by pen, finger or mouse. The device reads the page, the learner confirms or fixes what was read, and only the confirmed lines are checked, with the first wrong step marked on the page. A typed answer is always one press away. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card badge tooltip toggle-group select input textarea field label item alert spinner`. Hand-built: InkCanvas (`perfect-freehand`, toolbar on `toggle-group`), read-back card (ordered line fields on `card` + `input`), wrong-line ellipse overlay, first-wrong-step callout, StreamText status line. |

**Layout regions**
- Tablet landscape (the drawn layout, `W5-Ink`): app shell (rail dock with Library current, status bar; the status bar's command trigger shrinks to 200 px). Stage has no max width. Top: QuestionCard (the overline "Question 6 of 10 · show your working" is the page's h1, styled as an overline; static ConceptChip; stem). Below it the InkCanvas: toolbar row, paper (min height 380 px), footer row with the autosave note on the left and "Check my working" (primary, large) on the right.
- Read back (`W5-Ink-Read`): question card on top, then two equal columns (`split-even`): the paper (read-only, min height 300 px) on the left, the "Is this what you wrote?" card on the right.
- Graded (`W5-Ink-Graded`): two equal columns (`split-even`). Left: question card and the paper with a dashed ellipse in the danger colour around the first wrong line and the label "Line 3" beside it. Right: RubricResult.
- Desktop: same as tablet landscape inside the desktop shell (not drawn separately).
- Tablet portrait: not drawn. The `split-even` columns stay side by side until the stage is narrower than 560 px, then stack with the paper first and the card second.
- Phone (`W5-Ink-Phone`): no question card; the stem alone in reading type at 16 px. Compact toolbar (Pen, Eraser, Undo, then "Type" on the right). Paper min height 440 px. "Check my working" is a full-width large primary button under the paper. Bottom dock. Phone is the phone web app with no on-device model: reading and grading run in the cloud (RunBadge "Cloud"); offline, the read is queued ("Will run when online") and typing is offered.

**Components**: InkCanvas, QuestionCard, ConceptChip, RubricResult, RunBadge, StreamText (status line only), IconButton, Button, Select, TextArea, TextField. Screen-specific: read-back card (ordered list of editable line fields), first-wrong-step callout (`firstwrong` inside RubricResult), wrong-line ellipse overlay on the paper, caution row.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Empty | New question with ink | Ruled paper with placeholder "Write your working here". Placeholder hides on the first stroke. |
| Writing | Strokes on the paper | Strokes in the pen colour, width follows pressure. Footer: "Autosaved · write with a pen, finger or mouse". Strokes autosave every 2 s. |
| Tool selected | Toolbar button, or P / H / E / L while the toolbar or paper has focus | Chosen tool button has `aria-pressed=true`. |
| Lasso selection | Lasso tool, strokes enclosed | Dashed outline round the selection with "Move" and "Delete" (trash icon) buttons beside it. |
| Reading | "Check my working" pressed | Paper dims to 60% and strokes lock. Footer status with spinner: "Reading your handwriting on this device…". "Check my working" disabled. |
| Read back | Reading finished | Card "Is this what you wrote?" with RunBadge "On this device", lines 1 to n as editable fields labelled "Line 1", "Line 2"…, text "Fix anything we misread, then check it. Grading uses these lines, not the picture.", buttons "Looks right, check it" (primary) and "Back to my page" (ghost). |
| Read in the cloud | No local model, or the learner chose "Ask the cloud to read it" | Same read-back card with RunBadge "Cloud" (new, not on a board). |
| Hard to read | Device confidence low on a line | Caution row: "Some of line 3 is hard to read." with "Ask the cloud to read it" (cloud icon) and "Type it instead" (ghost, keyboard icon). The line number is the line in question. |
| Cloud read queued | Hard to read while offline | Card titled "Reading line 3 in the cloud" with RunBadge "Will run when online", text "You're offline. This will run when you're back online. Or type line 3 now.", button "Type line 3" (keyboard icon). |
| Cloud read unavailable | Hard to read when the cloud allowance is reached or workspace policy is device-only | Caution row "Some of line 3 is hard to read." with only "Type it instead"; text "The cloud can't read it this month. Type line 3 instead." (new, not on a board). |
| Grading | "Looks right, check it" pressed | StreamText preparing line "Checking against the rubric on this device…" (RubricResult grading state). |
| Graded | Grade returned | RubricResult: overline "Your working", score "2 out of 4" (score is a heading), RunBadge (md). First-wrong-step callout, e.g. "First wrong step: line 3. 15 ÷ 3 is 5, so x − 2 = 5, not 3. Everything after follows from that slip." Each criterion with icon, status word and reason, e.g. "Undoes the + 4 first" / "Met. Line 2 is right." / "1/1". Ellipse and "Line 3" label drawn on the paper. Buttons "Try again on a fresh page" (primary, small) and "See a similar question" (ghost, small). |
| Low-confidence grade | Grade confidence low | RubricResult caution row: "We're not sure about this grade. Check it with the cloud, or send it to your teacher." with "Check with the cloud" and "Send to my teacher". Offline: "The cloud check will run when you're online." with RunBadge "Will run when online". |
| Grading failed | Output fails validation after one repair | "Couldn't grade this one. Try again, or send it to your teacher." |
| Read failed | Reading returns nothing usable | "That didn't work. Try again." with "Try again" and "Type it instead" (new, not on a board; copy from the README Failed row). |
| Typed instead | "Type instead" / "Type" pressed | TextArea labelled "Your working", pre-filled with any confirmed lines, hint "Your ink is kept. Switch back any time." |
| Diagram labelling (Could) | Question with an image background | Blank paper with the pack diagram, dashed label boxes. Text under the canvas: "Write each label in its box. Typed labels are offered too." |
| Sketch to clean diagram (Could, wave 6) | Teacher or learner asks for a clean diagram | Card "Clean diagram" with RunBadge "Cloud", text "Your sketch, redrawn as line art you can add to notes." |
| Disabled | After submitting a test | Toolbar disabled, paper read-only. |

**Copy**
- Question overline (the h1): "Question 6 of 10 · show your working" (sample). Stem: "Solve 3(x − 2) + 4 = 19. Show each step." (sample).
- Toolbar (`role=toolbar`, "Ink tools"): "Pen (P)", "Highlighter (H)", "Eraser (E)", "Lasso select (L)", "Ink colour: black", "Ink colour: indigo", "Undo (Ctrl Z)", "Redo (Ctrl Shift Z)", Paper select labelled "Paper" with "Ruled", "Grid", "Blank", button "Type instead".
- Phone toolbar: "Pen", "Eraser", "Undo", button "Type".
- Paper (`role=application`, `aria-roledescription="drawing canvas"`, `tabindex=0`) accessible name: "Answer canvas, 4 lines written. Type instead is in the toolbar." (the count follows the stroke lines).
- Settings switch "Single-key shortcuts", hint "P, H, E and L pick ink tools while the canvas or its toolbar has focus." (new, not on a board). When it is off, tool names drop the letter, e.g. "Pen".
- Criteria status words: "Met." / "Missed." at the start of each reason (RubricResult rule; "Partly met." where it applies).

**Keyboard**
- Tab order: question card, toolbar (one tab stop per control), paper, footer button. "Type instead" is a toolbar button reachable by Tab, never in a menu.
- The paper is a single tab stop. Tab and Shift+Tab always leave it; nothing traps focus inside the canvas.
- P, H, E, L choose tools only while focus is inside the ink toolbar or on the paper, never while a text field (including a read-back line) has focus and never from elsewhere on the page. They are off when the "Single-key shortcuts" setting is off. Ctrl+Z undo and Ctrl+Shift+Z redo work whatever the setting.
- Read-back: Tab moves through line fields, then "Looks right, check it", then "Back to my page". Enter in a line field does not submit.
- Lasso selection: Delete removes the selection, Escape clears it.

**Acceptance criteria**
- [ ] Pen, finger and mouse all draw; while a pen is in range, touch input on the paper is ignored (palm rejection on).
- [ ] Strokes autosave every 2 s and survive a reload and going offline; the footer reads "Autosaved · write with a pen, finger or mouse".
- [ ] "Type instead" (desktop and tablet) and "Type" (phone) are visible on every ink question, reachable by Tab, and switch to the "Your working" text area in one press; switching back restores the ink unchanged.
- [ ] The canvas cannot be configured to hide the typed alternative on questions.
- [ ] The question overline "Question 6 of 10 · show your working" is the only h1 on the screen.
- [ ] The writable paper has `role=application`, `aria-roledescription="drawing canvas"`, `tabindex=0` and the name "Answer canvas, N lines written. Type instead is in the toolbar.", on tablet, desktop and phone.
- [ ] "Check my working" never grades directly: it always shows the read-back card first, and grading uses the confirmed text lines, not the image.
- [ ] Read-back card reads "Fix anything we misread, then check it. Grading uses these lines, not the picture." and its primary button is "Looks right, check it".
- [ ] Read-back card shows RunBadge "On this device" when the local model read it, "Cloud" when the cloud read it, "Switched to cloud" when the SDK fell back.
- [ ] Every grade shows a RunBadge, a score heading, every criterion with a status word and reason, and the first wrong step when the answer has one; the matching line on the paper gets the dashed ellipse and "Line N" label.
- [ ] Hard to read: "Ask the cloud to read it" runs a cloud read for that line only; offline it shows the queued card with "Will run when online" and "Type line N".
- [ ] Allowance reached or device-only policy: no "Ask the cloud to read it" button appears; typing is offered.
- [ ] No local model: reading and grading route to the cloud (Kernel rule 6) with "Cloud" badges; offline with no local model, the read is queued and the typed alternative is offered.
- [ ] Reading and grading status lines are in an `aria-live=polite` region; the read-back card and the grade are announced once when they appear.
- [ ] Focus moves to the "Is this what you wrote?" heading when the read-back appears, and to the score heading when the grade appears; "Back to my page" returns focus to the paper.
- [ ] P, H, E and L change the tool only while the ink toolbar or paper has focus; pressing them in a read-back line field, the typed answer or anywhere else types the letter or does nothing. With "Single-key shortcuts" off they do nothing anywhere and tool names drop the letter.
- [ ] Under `pointer: coarse`, every toolbar button, the Paper select, "Type instead" / "Type" and the footer buttons are at least 44 × 44 px; RunBadges keep their visual size and get a 44 px hit area.
- [ ] At 320 px wide (and at 400% zoom of a 1280 px window) there is no horizontal page scroll: the toolbar wraps, the paper fits the stage width, and the read-back and graded columns stack (paper first) through the stage container query (`split-even` below 560 px of stage width), not a viewport media query.
- [ ] With forced colours on, pressed tool and colour buttons keep a visible outline, strokes, the wrong-line ellipse and the "Line 3" label stay visible, RunBadges keep a border, and focus rings show.
- [ ] Under reduced motion the reading spinner is replaced by static text and no transitions run.
- [ ] Phone layout matches `W5-Ink-Phone`: stem only, compact toolbar, full-width "Check my working". On phone, read-back and grade show only "Cloud" or "Will run when online", never "On this device".

### S5.2 Smart dictation

| | |
|---|---|
| Boards | `W5-Dictation`, `W5-Dictation-Phone`, `W5-Dictation-States` |
| Who sees it | Everyone (any role, any workspace), in any text field that takes free text. |
| Route | No own route. Drawn on `/w/:wid/packs/:packId/practice/:setId?`; the same field behaviour applies in Notes, Doubt chat, Research and every TextField or TextArea. |
| Wave · priority | 5 · Should (from the feature map: Smart dictation: speak, get clean text) |
| Purpose | People speak instead of typing. Speech is transcribed in the cloud through Firebase AI Logic, then the device tidies the words using the open pack's vocabulary, with one-step undo back to the transcribed words. So dictation needs a connection. Offline, people type or record for later. The browser's own speech input is an optional switch, off unless the organisers approve it. Spoken commands show as chips and never apply by themselves; voice never submits anything. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card badge tooltip toggle-group input-group textarea field label dropdown-menu progress spinner sonner`. Hand-built: DictationField (transcribed and clean text, struck-through fillers, level meter, command chip), recorded-offline card. |

**Layout regions**
- Desktop (`W5-Dictation`): app shell, Library current. Stage max 760 px. Title row: h1 "Practice: Preload" and "2 of 6" (muted, tabular). QuestionCard: overline, static ConceptChip, stem, segmented control "Answer with" (Type, Write, Speak), then the DictationField (label "Your answer", editable box min height 140 px at 16 px text, mic button inside the box at the right, status line under the box). Card footer: hint on the left, "Check" (primary) on the right.
- Tablet: not drawn. Same as desktop in the rail shell.
- Phone (`W5-Dictation-Phone`): stem at 16 px, the DictationField (placeholder "Speak your answer. Your words appear when you stop." while listening, status "Listening… Tap the mic to stop."), then a centred 72 px mic button with "Tap to stop" under it while listening. Bottom dock. Phone is the phone web app with no on-device model, so clean-up also runs in the cloud and Done shows only "Cloud".

**Components**: DictationField (wrapping TextField or TextArea), QuestionCard, ConceptChip, RunBadge, Button, Toast. Screen-specific: segmented control "Answer with" (`segmented` radiogroup), level meter, command chip (`cmdchip`), recorded-offline card.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Idle | Field with dictation, not listening | Placeholder "Type, or hold Ctrl+Space to speak". Status: "Hold Ctrl+Space or press the mic to speak." Mic button outlined, name "Dictate". |
| Listening | Holding Ctrl+Space, or mic pressed | Mic filled, `aria-pressed=true`, name "Stop dictating". Field ringed. No live words: placeholder "Speak your answer. Your words appear when you stop." Status with level meter: "Listening… Release Ctrl+Space or press the mic to stop." Phone status: "Listening… Tap the mic to stop." |
| Transcribing | Speech stopped; audio sent to the cloud | Placeholder "Your words will appear here." Status with spinner: "Turning your speech into text…" |
| Cleaning up | Transcript returned | Transcribed words in muted italic, fillers struck through, replacements shown. Status: RunBadge "Cloud", spinner, "Tidying this up on your device… Subject words come from this pack." |
| Done | Clean-up finished | Clean text replaces the transcribed words. Status: RunBadges "Cloud" and "On this device", "Transcribed in the cloud, tidied up on this device." and link "Undo clean-up". |
| Done in the cloud | No local model, phone, or a language other than English | Status: RunBadge "Cloud", "Transcribed and tidied up in the cloud." (new, not on a board), "Undo clean-up". For a language other than English, the badge reason reads "On-device answers are in English, so the cloud answered this one." |
| Offline | Mic pressed with no connection | Placeholder "Type your answer". Mic name "Record for later". Status: "Dictation needs a connection to turn speech into text. Type for now, or record and we'll transcribe it when you're back online." |
| Recorded offline | Recorded with no connection | Card "Recording, 0:42" (sample) with RunBadge "Will run when online", "Saved. It will be transcribed when you're back online." and "Delete recording". Back online, it goes through Transcribing, Cleaning up and Done. |
| Cloud not available | Allowance reached, or workspace policy is device-only | Mic disabled, name "Dictation unavailable". Status: "Dictation needs the cloud, and it isn't available in this workspace right now. Type your answer instead." (new, not on a board). |
| Undo clean-up | "Undo clean-up" pressed | Transcribed words return. Toast: "Raw words restored" with "Redo". Undo is offered for 10 s in the toast and from the field's menu after that. |
| Command heard | Speech matched a command | Text unchanged. Chip in the status line: list icon, "Heard: “make that a list”", "Apply" (primary, small), "Cancel" (ghost, small). |
| Microphone off | Permission denied | Placeholder "Type your answer". Mic disabled, name "Dictation unavailable". Status with info icon: "The microphone is off for this site. Type instead, or allow the microphone in your browser settings." |

**Copy**
- Field label "Your answer" (`id="ans-l"`); status line `id="ans-status"`.
- Segmented control "Answer with", in this order everywhere: "Type", "Write", "Speak".
- Footer hint: "Nothing is submitted by voice. Press Check when you're ready."
- Mic names: "Dictate", "Stop dictating", "Record for later", "Dictation unavailable".
- Phone: "Tap to stop" under the large mic while listening.
- Browser speech input switch in Settings, shown only if the organisers approve it, off by default: "Use this browser's speech input" (new, not on a board).
- Sample text: transcribed "so um preload is basically how stretched the the ventricle is before it squeezes and and more stretch means"; clean "Preload is how stretched the ventricle is before it contracts. More stretch means a stronger contraction, up to a limit (the Frank–Starling law)."

**Keyboard**
- Hold Ctrl+Space while focus is in a dictation field to talk; release to stop. The mic button toggles with Enter or Space, so no chord is needed.
- Escape while listening stops listening; what was recorded is transcribed as usual (new, not on a board).
- Command chip: Tab reaches "Apply" then "Cancel"; Enter on "Apply" applies. Nothing applies without Apply or Enter.
- "Undo clean-up" is a link in the status line, reachable by Tab; Ctrl+Z in the field after clean-up also restores the transcribed words.
- Segmented "Answer with": arrow keys move between Type, Write and Speak.

**Acceptance criteria**
- [ ] Every TextField and TextArea that takes free text shows the mic button; the field still accepts typing at all times.
- [ ] The answer field is a labelled, editable textbox: `role=textbox`, `aria-multiline=true`, `aria-labelledby="ans-l"` (the "Your answer" label) and `aria-describedby="ans-status"` (the status line). Transcribed and clean text can be edited by keyboard in every state. A native `<textarea>` with the same label and description meets this too.
- [ ] "Answer with" lists Type, Write, Speak in that order, here and on every screen that offers answer modes.
- [ ] No words appear while listening; the field shows "Speak your answer. Your words appear when you stop." After stopping, Transcribing shows, then the transcribed words stay visible (struck-through fillers) during clean-up; clean text never replaces them without the cleaning state showing first.
- [ ] Every recording, short or long, is transcribed in the cloud through Firebase AI Logic. There is no length rule.
- [ ] Clean-up is sent with the open pack's vocabulary; subject terms from the pack are spelled as in the pack.
- [ ] Done shows RunBadge "Cloud" for the transcription and "On this device" when the local model ran the clean-up. With no local model, on phone, or for a language other than English, clean-up runs in the cloud and only "Cloud" shows.
- [ ] Offline, the mic becomes "Record for later". A recording is saved with "Will run when online", survives a reload, and is transcribed when the connection returns. "Delete recording" removes it. Nothing is lost offline.
- [ ] Allowance reached or device-only policy: no audio is sent, the mic is disabled, the status explains, and typing works.
- [ ] The browser speech input switch is off by default and hidden unless the organisers approve it. Turning it on changes only the transcript source; the states above stay the same.
- [ ] Spoken commands only show a chip; the text changes only after "Apply" or Enter. "Cancel" removes the chip and leaves the text as it was.
- [ ] Voice never submits a form: saying "check", "submit" or "send" does not press any button.
- [ ] Mic button has `aria-pressed` and names "Dictate" / "Stop dictating"; the status line is `aria-live=polite` and announces listening, transcribing, cleaning up and done once each.
- [ ] Permission denied: mic disabled with name "Dictation unavailable", status explains, typing works.
- [ ] Undo restores the transcribed words; the toast offers "Redo" for 10 s.
- [ ] The field's menu (where "Undo clean-up" lives after the toast closes) is the shadcn DropdownMenu (Radix); Escape closes it and returns focus to the field.
- [ ] Under `pointer: coarse`, the mic button, segmented options, "Apply", "Cancel" and "Check" are at least 44 × 44 px; the phone mic stays 72 px.
- [ ] At 320 px wide there is no horizontal page scroll: the segmented control, field, status line and command chip wrap inside the stage, which reflows by its container query, not a viewport media query.
- [ ] With forced colours on, the listening mic and the selected "Answer with" option are marked by an outline or border, not only fill; struck-through fillers keep the strike line; RunBadges keep a border.
- [ ] Under reduced motion the level meter and spinner are static.
- [ ] Phone layout matches `W5-Dictation-Phone`: no live words while listening, "Listening… Tap the mic to stop.", and only "Cloud" or "Will run when online" badges.

### S5.3 Voice commands

| | |
|---|---|
| Boards | `W5-Voice` |
| Who sees it | Everyone with the command palette (all roles). |
| Route | Overlay on any route, opened the same way as the S1.7 command palette (Back closes it). |
| Wave · priority | 5 · Should (from the feature map: Command palette and voice commands) |
| Purpose | Extends the S1.7 command palette with speech: the learner says what they want, the device works out the action, and shows it as a selected option with where it will run. Nothing runs until Enter or a spoken "yes". |
| shadcn/ui | `pnpm dlx shadcn@latest add command button tooltip kbd`. Hand-built: listening status row with level meter, RunHint on option rows. |

**Layout regions**
- Desktop (`W5-Voice`): the current screen (Today in the board) under a scrim; palette dialog aligned to the top (96 px from the top). Search row: mic icon in place of the search icon, the input showing the transcribed words, mic icon button ("Speak again") at the right. Status row under the search row: Cloud badge and "Your words were transcribed in the cloud." The board shows the Understood state. Listbox with group "Best match". Footer line.
- Tablet: same as desktop. Phone: the S1.7 phone palette (full screen) with the same listening row (not drawn). Phone web has no on-device model, so understanding runs in the cloud ("Understood in the cloud…") and offline it shows the queued row.

**Components**: CommandPalette, RunHint, IconButton. Screen-specific: listening status row with level meter.

**As built (MD-324, palette voice)**: the palette's mic uses the dictation recorder and the Kernel `transcribe` task, but a command is never queued: offline it shows "Voice commands need a connection. Type your command instead." and starts no recording. Only the transcription runs (no clean-up step). The words land in the input and then take the same path as typed words. Not built: the spoken "yes" that runs the selected option; Enter or a click is the only way to run.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Listening | Ctrl+Space held in the palette, or palette mic pressed | Input (name "Spoken command") stays empty; no live words (decision 15). Mic button pressed, name "Stop listening". Level meter and status: "Listening… release Ctrl+Space when you're done." |
| Transcribing | Speech stopped | Speech goes to cloud transcription through Firebase AI Logic. Status: "Turning your speech into text…" (new, not on a board). Offline: "Voice commands need a connection. Type your command instead." (new, not on a board). |
| Understanding | Transcript returned; input shows the words, e.g. "quiz me on chapter four" | S1.7 Understanding row: "Working out what you mean…" |
| Understood | Classifier returned an action | Group "Best match". First option selected: "Quiz me on Linear equations" with "· Chapter 4 · 10 questions", hint RunHint "Runs on this device" and Enter key. Second option "Open Chapter 4: Linear equations", hint "Pack". Footer: "Understood on this device. Nothing runs until you press Enter or say “yes”." |
| Understood in the cloud | No local model | Same rows; footer "Understood in the cloud. Nothing runs until you press Enter or say “yes”." (new, not on a board). |
| Confirm a change | Matched action changes data | S1.7 confirm row, e.g. "Move 12 due cards to Friday?" with "Enter to confirm". |
| Couldn't understand | No action matched | S1.7 copy: "We couldn't work that out. Try a short phrase, like “quiz me on fractions”." |
| Needs the cloud, offline | Matched action is cloud-only | Option with RunHint "Uses the cloud" and the line "You're offline. This will run when you're back online." (S1.7 copy). Pressing Enter queues it. |
| Microphone off | Permission denied | Palette mic disabled; the S5.2 microphone-off line. Typing works. |

**Copy**
- Palette mic when idle (from S1.7): "Speak a command (hold Ctrl Space)". When listening: "Stop listening".
- Palette footer when idle (from S1.7): "Hold Ctrl+Space to speak".
- RunHint labels on options: "Runs on this device", "Uses the cloud".

**Keyboard**
- Ctrl+K opens the palette; inside it, hold Ctrl+Space to speak, release to stop. The mic button toggles with Enter or Space.
- Arrow keys move through options; Enter runs the selected option; Escape closes and returns focus to where it was.
- While listening, Escape stops listening first; a second Escape closes the palette (new, not on a board).

**Acceptance criteria**
- [ ] Speaking fills the input with the live words; after release the understood actions appear under "Best match" with the first one selected.
- [ ] Every option that would run an AI task shows a RunHint ("Runs on this device" or "Uses the cloud") before it runs; no RunBadge appears on an option, and the hint is plain text inside the option, not a nested button.
- [ ] Nothing runs on speech alone: an action runs only after Enter, a click, or the spoken word "yes" while the understood list is showing; actions that change data still need the confirm row.
- [ ] Intent classification runs on the device when the local model is ready (footer "Understood on this device…") and in the cloud otherwise.
- [ ] Offline with no local model, free speech shows "Couldn't understand" or the queued row; exact matches to apps, packs and concepts still work with no AI.
- [ ] The listening status line is `aria-live=polite`; the selected option's accessible name includes its hint.
- [ ] The palette is the shadcn Command inside a Radix Dialog (`CommandDialog`), with no native `<dialog>` and no hand-made focus trap; the page behind cannot be reached; focus stays in the input while listening and returns to the previous element on close.
- [ ] Under `pointer: coarse`, the mic button and every option row are at least 44 px tall.
- [ ] At 320 px wide the palette fits the viewport with no horizontal scroll; long option text wraps.
- [ ] With forced colours on, the selected option has a visible outline, the pressed mic is marked by more than fill, and RunHint glyph and text stay visible.
- [ ] Under reduced motion the level meter is static.

### S5.4 Teach-back

| | |
|---|---|
| Boards | `W5-TeachBack`, `W5-TeachBack-States` |
| Who sees it | Learner (any workspace) |
| Route | `/w/:wid/packs/:packId/learn/:conceptId/teach-back` (new, not in the route table). Opened from "Teach it back" on the concept map panel (S5.5) and "Teach it back instead" on the viva offline state (S6.4). |
| Wave · priority | 5 · Should (from the feature map: Teach-back mode) |
| Purpose | The learner explains a concept in their own words by typing, writing or speaking. The device checks which of the pack's key points they covered (coverage, never style) and asks one follow-up question. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card badge tooltip toggle-group textarea field label item alert spinner`. Hand-built: DictationField, InkCanvas, StreamText, MasteryMeter. |

**Layout regions**
- Desktop (`W5-TeachBack`): app shell, Library current. Stage max 820 px. Header: overline, page title (the prompt, h1), lead line. Card "Your explanation" with the explanation in reading type, a meta line on the left and "Edit" link on the right. Rubric section: heading "What you covered" with RunBadge (md), criteria list without points, then an inset card "One question for you" with the question and two buttons.
- Prompt (`W5-TeachBack-States`): card with the prompt heading, segmented "Answer with" (Type, Write, Speak), "Start".
- Tablet, phone: not drawn. Single column at every width; on phone the dock is at the bottom and buttons stack full width. On phone (phone web, no on-device model) the check runs in the cloud, as in "Checked in the cloud", and offline it is queued.

**Components**: RubricResult (criteria list, no score), DictationField (Speak), InkCanvas (Write), TextArea (Type), StreamText (status line), RunBadge, MasteryMeter, Button, Link. Screen-specific: segmented control "Answer with" (`segmented` radiogroup).

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Prompt | Teach it back opened from a concept | Card heading "Explain afterload to a friend who missed the lecture" (concept name varies). Segmented "Answer with": "Type", "Write", "Speak" (Speak selected). Button "Start". |
| Answering | "Start" pressed | The chosen input: TextArea, InkCanvas with read-back (S5.1), or DictationField (S5.2). |
| Checking | Explanation submitted | StreamText status with pulsing dots: "Comparing with the pack's key points on this device…" |
| Checked | Check finished | "Your explanation" card with meta "Spoken, cleaned up on this device" and "Edit". "What you covered" with RunBadge; each key point with met or missed icon and reason, e.g. "Afterload is the resistance the ventricle ejects against" / "Covered."; "Higher afterload lowers stroke volume" / "Covered as “less blood gets out each beat”."; missed: "The heart's work and oxygen demand rise" / "You said “works harder” but not why that matters." Inset card "One question for you" with the question, "Answer it" (primary, small, mic icon) and "Skip" (ghost, small). |
| All covered | Every key point present | Success icon, heading "You covered all 4 key points" (count from the pack), "Afterload moves up to Secure." and RunBadge "On this device". |
| Checked in the cloud | No local model | Same as Checked, RunBadge "Cloud"; status line while checking "Asking the cloud…". |
| Queued | Offline with no local model | StreamText queued card: "You're offline. This will run when you're back online." with RunBadge "Will run when online". |
| Allowance reached, no local model | Cloud allowance used | Banner: "Teach-back checks are paused until 1 December" / "Your workspace has used this month's cloud allowance. Ask your teacher if you need it sooner." The explanation is saved (new, not on a board; pattern from the W6-States allowance banner). |

**Copy**
- Overline "Teach it back". Lead: "Say it, write it or type it in your own words. Your device checks it against the pack's key points."
- Field label: "Your explanation". Meta line variants: "Spoken, cleaned up on this device" (board); "Written, read on this device", "Typed" (new, not on a board).
- Follow-up heading: "One question for you".

**Keyboard**
- Segmented control: arrow keys move between Type, Write, Speak; Tab to "Start".
- After the check, focus moves to "What you covered"; Tab reaches each criterion's text in order, then "Answer it", "Skip".
- "Edit" reopens the explanation in the chosen input with the text kept.

**Acceptance criteria**
- [ ] Type, Write and Speak are all available, in that order; Type works with no microphone and no pen.
- [ ] Results list every pack key point for the concept with an icon and a status word for screen readers ("Covered" or "Missed"), not icons alone.
- [ ] The check judges coverage only; reasons never comment on grammar, spelling or style, and never praise ("Covered." is the met reason).
- [ ] An explanation of fewer than 5 words is not checked: "Check my explanation" stays off and the line under it reads "Write at least 5 words to check it." (words are counted by the browser's word segmenter, so languages written without spaces count properly). A short explanation cannot score "all covered": at most one key point per three words counts as covered, the ones it states most plainly first; the rest show as missed with the plain nudge.
- [ ] Exactly one follow-up question is shown; "Skip" closes it without changing mastery.
- [ ] RunBadge shows "On this device" or "Cloud" on the result; the checking line is in an `aria-live=polite` region and the result is announced once.
- [ ] Offline with a local model, teach-back works fully for Type and Write; Speak follows S5.2 offline (record for later). Offline without a local model, the explanation is saved and queued.
- [ ] Mastery change is shown only when the learner model records it; the meter has a text label.
- [ ] Under `pointer: coarse`, buttons, the "Edit" link and segmented options are at least 44 px tall.
- [ ] At 320 px wide there is no horizontal page scroll; the segmented control and button rows wrap within the stage, which reflows by its container query.
- [ ] With forced colours on, met and missed icons and words stay visible, the selected "Answer with" option has an outline, and RunBadges keep a border.

### S5.5 Concept map

| | |
|---|---|
| Boards | `W5-ConceptMap`, `W5-ConceptMap-Phone` |
| Who sees it | Learner (any workspace) |
| Route | `/w/:wid/packs/:packId/map`; the concept panel adds `?concept=:conceptId` (new, not in the route table). |
| Wave · priority | 5 · Should (from the feature map: Concept map coloured by mastery) |
| Purpose | Shows the pack's prerequisite graph with each concept shaded by the learner's mastery, so they can see what builds on what and jump to Learn, Practise or Teach it back. The list view is the accessible alternative and the phone default. No AI runs on this screen. |
| shadcn/ui | `pnpm dlx shadcn@latest add button badge tooltip toggle-group item scroll-area sheet drawer`. Hand-built: concept map SVG and list view, legend, MasteryMeter, Panel (`<aside>` on desktop). |

**Layout regions**
- Desktop (`W5-ConceptMap`): app shell with side panel. Stage wide (up to 1200 px). Header: overline (pack name), title "Map", segmented "Show as" (Map, List) on the right. Mastery legend row. Card with the map (nodes 160 × 44 px, shaded `mastery-0` to `mastery-4`, level number at the right of each node; selected node has a 3 px `focus` outline; lines join each concept to what it builds on). Right side panel for the selected concept.
- Tablet: not drawn. Rail shell; the panel opens over the stage (README rule).
- Phone (`W5-ConceptMap-Phone`): title "Map", segmented "Show as" with List selected, then an indented list (16 px per depth level) of concepts, each with its level chip, name and a chevron. Bottom dock.

**Components**: ConceptChip, MasteryMeter, Panel, Sheet, List, Button, IconButton. Screen-specific: segmented control "Show as" (`segmented` radiogroup), map SVG, legend.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Map | Default on desktop and tablet | Legend and map as described. |
| Concept selected | Node or list item chosen | Panel heading with the concept name ("Preload"), close button "Close", MasteryMeter with note ("Last practised Monday"), one-line summary ("How stretched the ventricle is before it contracts."), "Builds on" chips, "Leads to" chips, buttons "Learn" (primary, small), "Practise" (small), "Teach it back" (ghost, small). |
| List | "List" chosen, or phone | Indented list in prerequisite order; each row's accessible name includes "mastery N of 4". |
| Sources | The pack cites the concept | Panel group "From your material" with chips "p. 12" (or "Source 2, p. 12" when the pack cites more than one file), accessible name "Source: page 12". The pack keeps only an opaque id per file, so files are numbered, not named; the source text panel is S5.6. |
| Not started anywhere | New pack, no study yet | Every node at level 0 "Not started"; map still shown (new, not on a board: no extra copy). |

**Copy**
- Segmented "Show as": "Map", "List".
- Legend: "0 Not started", "1 Introduced", "2 Practising", "3 Secure", "4 Mastered", "Lines join a concept to what it builds on".
- Map accessible name: "Concept map of cardiac output: 9 concepts joined by prerequisite links, shaded by mastery. Use Show as list for a text version." (pack name and count vary).
- Panel field labels: "Builds on", "Leads to".

**Keyboard**
- Segmented control: arrow keys switch Map and List.
- List view: Tab or arrow keys through rows; Enter opens the concept panel (sheet on phone).
- Map view: the nodes are focusable (Tab enters the map; arrow keys move along the links, Right to what builds on the concept, Left to what it builds on, Up and Down inside a column; Enter or Space opens the panel). Concept chips in the panel and the List view are the other paths. Escape closes the panel and returns focus to the node or row that opened it.

**Acceptance criteria**
- [ ] Every node shows its level number and every list row has a level chip plus "mastery N of 4" for screen readers; colour is never the only signal.
- [ ] Phone opens in List view; desktop and tablet open in Map view.
- [ ] The map is a `role=group` (not `role=img`, which would hide the focusable nodes) with an accessible name that points to "Show as list"; each node is a button named "Title, mastery N of 4: Level name".
- [ ] Choosing a concept opens the panel (desktop), an overlay panel (tablet) or a sheet (phone); Back closes it; focus returns to the opener.
- [ ] While the tablet overlay panel or the phone sheet is open, the page behind it is `inert`; the sheet has a visible "Close" button and focus moves to its heading on open.
- [ ] "Builds on" and "Leads to" chips open that concept's panel.
- [ ] Works fully offline; no RunBadge appears because no AI runs.
- [ ] Under `pointer: coarse`, list rows, concept chips, segmented options and panel buttons are at least 44 px tall.
- [ ] At 320 px wide the list reflows with no horizontal page scroll (deep rows keep their indent and wrap their names); the map card scales to the stage width.
- [ ] With forced colours on, nodes keep their outline, name and level number, the selected node is marked by more than fill, and legend swatches show their digits.

### S5.6 Source citations

| | |
|---|---|
| Boards | Citation chips in `W3-Learn` and `W3-Learn-Phone` (S3.4), "Source citation" cell in `W3-Learn-States`; chips also appear in Notes (`W3` notes) and in Doubt chat answers (`W6-Doubt`). |
| Who sees it | Learner (any workspace) |
| Route | Panel on the Learn route: `/w/:wid/packs/:packId/learn/:conceptId?panel=source&ref=:refId` (new, not in the route table). |
| Wave · priority | 5 · Should (from the feature map: Source citations: jump to the page) |
| Purpose | Every explanation paragraph built from a source carries a chip naming the slide or page. Opening it shows the extracted text from that place in the source. The original file stays on the uploader's device, so only extracted text is shown. No AI runs. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card tooltip scroll-area sheet drawer`. Hand-built: citation chips in ReaderBlock, source panel (Panel `<aside>` on desktop). |

**Layout regions**
- Desktop: chip at the end of the paragraph in the reader (`primary-soft` chip). Opening it shows the source panel in the right side panel slot: heading (slide or page), close button, the extracted text in an inset card, and a caption line naming the source file.
- Tablet: panel opens over the stage. Phone: the panel becomes a Sheet.

**Components**: ReaderBlock (citation chips), Panel, Sheet, IconButton. Screen-specific: source panel.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Chip | Paragraph has a source reference | Chip text "Slide 12" (or the page), accessible name "Source: lecture slides, slide 12". |
| Source open | Chip opened | Panel heading "Slide 12", close button "Close source", inset quote “SV = EDV − ESV. Normal resting SV ≈ 70 mL.” (sample), caption "CVS lecture 2 slides · the original file is on your teacher's device, so only the extracted text is shown." |
| Own upload | The learner built the pack on this device | Caption "CVS lecture 2 slides · extracted text from your file." (new, not on a board). |
| Reference missing | The source reference no longer resolves | "This source isn't in the pack any more." (new, not on a board). |

**Copy**
- Chip text: "Slide N" or "p. N" (from the pack's source reference).

**Keyboard**
- Chips are links in the reading flow, reachable by Tab; Enter opens the panel and moves focus to its heading; Escape or "Close source" closes it and returns focus to the chip.

**Acceptance criteria**
- [ ] Every chip is a link whose accessible name starts with "Source:" and names the source and location.
- [ ] Opening a chip shows only extracted text; no original file is downloaded or requested from another device.
- [ ] Works fully offline once the pack is synced; no RunBadge because no AI runs.
- [ ] Back closes the panel; focus returns to the chip.
- [ ] On tablet (overlay panel) and phone (sheet) the page behind is `inert` while the source is open.
- [ ] Under `pointer: coarse`, chips keep their visual size and get a 44 px hit area from a pseudo-element; "Close source" is at least 44 × 44 px.
- [ ] At 320 px wide the chip wraps with its paragraph and the sheet's quote and caption wrap with no horizontal scroll.
- [ ] With forced colours on, chips keep a visible border and the inset quote keeps its edge.
- [ ] The same chip and panel behaviour applies in Notes and in Doubt chat answers.

## Waves 6 and 7 · Key screens

### S6.1 Listen

| | |
|---|---|
| Boards | `W6-Listen`, `W6-Listen-Phone`, "Audio not downloaded" cell in `W6-States` |
| Who sees it | Learner (any workspace). Teachers generate the audio in Pack Builder. |
| Route | `/w/:wid/packs/:packId/listen` |
| Wave · priority | 6 · Should (from the feature map: Audio lessons and two-teacher discussions) |
| Purpose | Key-screen design. Plays a pack's narrated lessons and two-teacher discussions with a synced transcript, offline once downloaded. Audio is made in the cloud (TTS) when the pack is built and cached on the device; playback runs no AI. Still to decide in the build session: phone full-screen player, tablet layout, how and where audio is generated and the generating state, download size and progress display, transcript auto-scroll and click-to-jump behaviour, slider step size, background playback and media keys, error and buffering visuals. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card item slider tooltip spinner`. Hand-built: AudioPlayer (on `slider` + `button`, transcript sync), mini player bar, offline tick. |

**Layout regions**
- Desktop (`W6-Listen`): app shell, Library current. Stage max 820 px. Header: overline "Cardiac output and its regulation · Listen", title (the track), offline tick line. AudioPlayer row: play/pause, current time, scrubber, total time, "Back 15 seconds", speed button. Transcript card with heading "Transcript" and "Hide transcript" link; lines labelled by speaker, current line highlighted. Below, a list of the pack's other audio: downloaded items play; not-downloaded items show "Download".
- Phone (`W6-Listen-Phone`): overline "Listen", pack name as title, list of tracks. A mini player bar sits above the bottom dock: play/pause (44 px), track title (one line, truncated), "03:12 / 08:40".
- Tablet: not drawn.

**Components**: AudioPlayer, List, Button, IconButton, Link. Screen-specific: offline tick, mini player bar.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Playing | Play pressed | Play button shows pause, name "Pause", `aria-pressed=true`. Current transcript line highlighted. |
| Paused | Pause pressed | Play icon, name "Play". |
| Buffering | Audio not ready yet | Spinner inside the play button. |
| Speed | Speed button | Cycles 0.75×, 1×, 1.25×, 1.5×, 2×; name "Speed 1.25 times". |
| Transcript hidden | "Hide transcript" | Card collapses; link becomes "Show transcript" (new, not on a board). |
| Not downloaded, online | Track not cached | List meta "Download to play offline" with "Download". |
| Not downloaded, offline | Listen offline, not cached | Card "Narrated lesson: Contractility" with "Download this lesson when you're online to play it offline." |
| Error | Audio fails to load | "This lesson didn't load. Try again." |

**Copy**
- Offline tick: "Available offline · 8 minutes 40 seconds". List meta: "6 minutes · available offline" (desktop; the board still reads "6 minutes · on this device"), "8 min · available offline" and "6 min · available offline" (phone).
- Scrubber accessible text: "3 minutes 12 seconds of 8 minutes 40 seconds".
- Speakers: "Teacher A", "Teacher B".

**Keyboard**
- Tab: play, scrubber, back 15 seconds, speed, transcript toggle, transcript lines, track list.
- Space or Enter on play toggles; the scrubber is a slider (Left/Right step, Home/End to the ends).

**Acceptance criteria**
- [ ] Nothing autoplays, including after opening a track or finishing one.
- [ ] The transcript is available for every track and is one press away when hidden; each line names the speaker.
- [ ] A downloaded track plays with the network off.
- [ ] Storage is shown as "Available offline", in plain text, never as a RunBadge; the words "On this device" never describe a download on this screen.
- [ ] Play has `aria-pressed` and a name that matches its action; the scrubber reports time as text.
- [ ] The phone mini player play button is 44 × 44 px.
- [ ] Under `pointer: coarse`, play, "Back 15 seconds", speed, "Hide transcript", "Download" and track rows are at least 44 px; the scrubber thumb has a 44 px hit area.
- [ ] At 320 px wide the player row wraps (times under the scrubber if needed) and the transcript and track list reflow with no horizontal scroll; the stage reflows by its container query.
- [ ] With forced colours on, the current transcript line is marked by more than a background (an outline or border), and the scrubber track, progress and thumb stay visible.
- [ ] Under reduced motion the current-line highlight moves without scrolling animation.

### S6.2 Doubt chat

| | |
|---|---|
| Boards | `W6-Doubt`; entry point "Ask about this" in the explain bar of `W3-Learn`; "Doubt chat, offline" and "Allowance reached" cells in `W6-States` |
| Who sees it | Learner (any workspace) |
| Route | Side panel `?panel=ask` on `/w/:wid/packs/:packId/learn/:conceptId` |
| Wave · priority | 6 · Should (from the feature map: Doubt chat) |
| Purpose | Key-screen design. Learners ask questions about a passage they are reading. Every question is anchored to a passage and answered from the pack. Follow-ups stay in that passage's thread; a new passage starts a new thread. There is no free multi-turn chat. The first answer runs on the device (single turn); the learner can ask the cloud for more, and follow-ups stream from the cloud with that thread as context. Still to decide in the build session: phone sheet layout, empty state, how questions on a page are kept and cleared, where "Save to notes" and "Make a card" put things, image questions, and the no-local-model offline copy. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card badge tooltip input-group textarea scroll-area sheet drawer alert spinner`. Hand-built: Panel (`<aside>` with `scroll-area` on desktop), question-and-answer card with quoted passage, StreamText, RunHint, DictationField (the input), citation chips. |

**Layout regions**
- Desktop (`W6-Doubt`): Learn reader in the stage (left aligned, h1 "Preload"), the panel on the right. Panel head: h2 "Questions on this page", sub line "Answered from this pack", close button "Close". Body: one inset card per question. A question asked from a selection starts with the quoted passage, then the question as a small heading, then the answer in reading type (15 px) with citation chips, a row with "Save to notes" and "Make a card" (ghost, small) and the RunBadge, then "Ask the cloud for more" (small) with a RunHint beside it. A follow-up gets its own card in the same passage's thread, under the first card, with no quote, where the cloud answer streams with a caret, the status line and "Stop". Footer: one input for a follow-up about the current passage, with an "Ask" icon button.
- Entry point: "Ask about this" in the Learn explain bar (S3.4, toolbar "Explain selection"), between "Analogy" and "Highlight". This is the only way to start a thread.
- Tablet: panel opens over the stage. Phone: Sheet (not drawn). Phone web has no on-device model, so the first answer comes from the cloud, as in "No local model", and offline questions wait with "Will run when online".

**Components**: Panel, StreamText, RunBadge, RunHint, ReaderBlock citation chips (S5.6), DictationField (the input), IconButton, Button, Card.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Asked from a passage | "Ask about this" on a selection | Panel opens with a new card quoting the passage, e.g. “It's set mostly by how much blood returns to the heart (venous return).”, and focus in the input. |
| Answering on the device | Question sent, local model ready | StreamText status "Thinking on this device…" (new for this screen; copy from `W7-Extension`), text streams in the card. |
| Answered on the device | Device answer done | Answer with citation chip ("Slide 13"), "Save to notes", "Make a card", RunBadge "On this device". Under it "Ask the cloud for more" with RunHint "Uses the cloud". |
| Follow-up | Question typed in the input while a passage thread is open | New card in that passage's thread, no quote. Online it goes to "Asking the cloud". |
| No passage yet | Panel open with no passage thread | Input disabled. Text: "Select a passage, then choose Ask about this." (new, not on a board). |
| Asking the cloud | "Ask the cloud for more" pressed, or a follow-up question sent online | StreamText: "Asking the cloud…" with "Stop"; text streams with a caret. |
| Answered in the cloud | Cloud stream done | Answer with citation chips, "Save to notes", "Make a card", RunBadge "Cloud". |
| No local model | Question sent with no local model, online | First answer streams from the cloud ("Asking the cloud…"), RunBadge "Cloud"; "Ask the cloud for more" is not shown (new, not on a board). |
| Offline | Cloud answer needed with no network | Board cell "Doubt chat, offline" (drawn before the redesign): "A quick answer from the pack, on this device:" with RunBadge "On this device", the short answer, then "The full answer will come when you're back online." with RunBadge "Will run when online". |
| Offline, no local model | No network and no local model | StreamText queued card: "You're offline. This will run when you're back online." with RunBadge "Will run when online". |
| Allowance reached | Cloud allowance used | On-device answers still appear when the local model is ready. "Ask the cloud for more" is replaced by the line "Cloud answers are paused until 1 December. Ask your teacher if you need them sooner." (new, not on a board; pattern from the W6-States banner "Research is paused until 1 December" / "Your workspace has used this month's cloud allowance. Ask your teacher if you need it sooner."). |
| Stopped | "Stop" or Escape | Partial text kept, muted, "Stopped" with "Retry". |
| Failed | Cloud error after retries | "That didn't work." with "Try again". |

**Copy**
- Panel title "Questions on this page"; sub line "Answered from this pack"; close button "Close".
- Panel body name "Questions and answers". Each question starts with the screen-reader-only text "You asked: ".
- Answer actions: "Save to notes", "Make a card", "Ask the cloud for more". RunHint: "Uses the cloud".
- Input name and placeholder "Ask a follow-up about this passage". Send button "Ask".
- Entry point in the Learn explain bar: "Ask about this".

**Keyboard**
- In the Learn explain bar, "Ask about this" is a toolbar button; Enter opens the panel with the selection quoted and focus in the input.
- Enter in the input sends; Shift+Enter is a new line. Escape while streaming stops; Escape otherwise closes the panel and returns focus to where it was opened.
- Tab inside a card: citation chips, "Save to notes", "Make a card", the RunBadge, "Ask the cloud for more".
- Hold Ctrl+Space in the input to dictate (S5.2).

**Acceptance criteria**
- [ ] "Ask about this" in the Learn explain bar opens the panel, quotes the selected passage at the top of a new question card, and puts focus in the input.
- [ ] The panel title is "Questions on this page" with the sub line "Answered from this pack"; questions render as cards on the page, not as left and right chat bubbles.
- [ ] Every question belongs to a passage thread. The input's name and placeholder are "Ask a follow-up about this passage", and it adds to the current passage's thread only. With no passage thread, the input is disabled; nothing can be asked without a passage.
- [ ] The first answer to a question runs on the device when the local model is ready and shows RunBadge "On this device"; it uses only the passage, the question and the pack (single turn).
- [ ] "Ask the cloud for more" carries RunHint "Uses the cloud" before it runs; no RunBadge appears before a result exists.
- [ ] "Ask the cloud for more" and follow-up questions stream from the cloud with that passage's questions as context, and the result shows RunBadge "Cloud".
- [ ] With no local model, and always on phone, the first answer comes from the cloud with RunBadge "Cloud".
- [ ] Answers cite the pack with S5.6 chips; an answer with no pack support says so instead of guessing.
- [ ] Waiting cloud answers run automatically when the network returns and replace the waiting line.
- [ ] Allowance reached: no cloud request is sent; on-device answers still work when the local model is ready.
- [ ] The panel body has `role=log`, `aria-live=polite` and the name "Questions and answers"; each question is preceded by screen-reader-only "You asked: "; a streaming answer has `aria-busy=true` and is announced once when done.
- [ ] A typed input is always available; voice is optional.
- [ ] Panel open moves focus to the input; close returns focus to the opener; Back closes the panel.
- [ ] On tablet (overlay) and phone (sheet) the page behind the panel is `inert`, and the sheet has a visible "Close" button.
- [ ] Under `pointer: coarse`, "Ask about this", "Save to notes", "Make a card", "Ask the cloud for more", "Stop", "Ask" and "Close" are at least 44 px; RunBadges and citation chips get a 44 px hit area.
- [ ] At 320 px wide the sheet's cards, quotes and action rows wrap with no horizontal scroll.
- [ ] With forced colours on, cards and the quoted passage keep a visible edge, RunBadges keep a border, and RunHint glyph and text stay visible.

**Build decisions (MD-300).** Settled in the build; they close the "still to decide" list above for this slice.
- The panel is an inline `<aside>` under the explain bar on every width (`?panel=ask`, so Back closes it); the overlay, sheet and `inert` page are not built. "Ask about this" is disabled until words are selected.
- Questions on a page are kept in memory for the visit to one concept and dropped when the concept or level changes. Only "Save to notes" keeps anything: the note is stored on this device, private to the signed-in person (`users/{uid}/notes` shape; no upload yet), and listed on that pack's home as "Your notes on this pack". "Make a card", citation chips, dictation, image questions and the tablet and phone layouts are follow-ups.
- Routing: the passage, the concept text, the question and (when short) the earlier questions of the thread go in one single-turn `explain` message: on the device when it is ready, online or offline. A thread of more than 3 turns or about 2,400 characters goes to the cloud as a `chat` conversation (the trace shows kind "chat"). When the cloud cannot be used (offline, a device-only workspace, allowance used up) the device answers from the newest turns that fit. "Ask the cloud for more" appears after a device answer only when it would really run in the cloud.

### S6.3 Research

| | |
|---|---|
| Boards | `W6-Research`, "Research, offline" and "Allowance reached" cells in `W6-States` |
| Who sees it | Learner (any workspace, where workspace policy allows cloud use) |
| Route | `/w/:wid/research` |
| Wave · priority | 6 · Should (from the feature map: Research with citations) |
| Purpose | Key-screen design. Answers a question from the web with numbered sources (cloud with search grounding), then lets the learner save it to their library or make cards. Still to decide in the build session: entry points (not in the dock; reached from the palette or elsewhere), past research list, phone and tablet layouts, the save-to-library destination picker, card generation review, and policy-off state. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card badge tooltip input-group input alert spinner`. Hand-built: StreamText, DictationField mic, numbered citation chips, source list. |

**Layout regions**
- Desktop (`W6-Research`): app shell. Stage max 860 px. Page head "Research" with sub line. Question row: large input with a mic button inside, "Research" (primary, large). Result card: heading (answer title) with RunBadge, answer in reading type with numbered citation chips, ordered source list (link plus source type), action row, caution line.
- Tablet, phone: not drawn. Single column; question row stacks on phone.

**Components**: TextField with DictationField mic, Button, StreamText, RunBadge, Banner, Link. Screen-specific: numbered citation chips, source list.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Researching | "Research" pressed | StreamText preparing "Asking the cloud…", then streaming with "Stop". |
| Result | Done | Heading, answer with chips "1", "2", "3", sources list, "Save to library", "Make cards from this", RunBadge "Cloud", caution line. |
| Offline | Research started with no network | Card with the question and RunBadge "Will run when online", "You're offline. This will run when you're back online." |
| Allowance reached | Over the cloud allowance | Warning banner "Research is paused until 1 December" / "Your workspace has used this month's cloud allowance. Ask your teacher if you need it sooner." Add "On-device tutoring still works." only when offline tutoring is ready on this device. |

**Copy**
- Sub line: "Answers from the web with sources. Uses the cloud."
- Input name "Research question"; mic "Speak your question".
- Result actions: "Save to library", "Make cards from this".
- Caution: "Web sources can be wrong. Check anything important with your teacher or textbook."

**Keyboard**
- Enter in the question runs Research; Tab reaches the answer, each citation chip, each source link, then the actions. Escape stops streaming.

**Acceptance criteria**
- [ ] The page says it uses the cloud before anything runs; every result has RunBadge "Cloud".
- [ ] Each numbered chip links to its source in the list and has an accessible name naming the source (e.g. "Source 1: Heart failure overview").
- [ ] "Save to library" uses the same label as the extension (S7.2).
- [ ] Offline the question is saved and runs when back online.
- [ ] Allowance reached shows the banner and disables "Research"; nothing is sent.
- [ ] Result is announced once when done.
- [ ] Under `pointer: coarse`, the mic button, "Research" and the action buttons are at least 44 px; citation chips get a 44 px hit area.
- [ ] At 320 px wide the question row stacks (input above "Research") and the answer, sources and actions wrap with no horizontal scroll; the stage reflows by its container query.
- [ ] With forced colours on, citation chips and the banner keep a visible border, and the RunBadge keeps a border.

**Build decisions (MD-301).**
- Route `/w/:wid/research`. Reached from "Research this on the web" on a Learn page (question and pack prefilled); there is no Dock item or palette entry yet.
- A `research` task with Google Search grounding (cloud only by the handoff policy). Numbered chips come from the grounding's supports (which stretch of the answer each source backs), never from the model's own text; the source list is numbered and the chips link to it.
- "Save as a note" (this build; "Save to library" and "Make cards" are later) is offered when the question came from a pack, and saves the answer with its sources as a note on that pack.
- Device-only workspace: the page says research is switched off and disables "Research". Allowance used up: "Research is paused for today." Offline: the question waits and its answer appears on the page when it has run; it counts as a cloud run like any other.

### S6.4 Voice viva

| | |
|---|---|
| Boards | `W6-Viva`, "Voice viva, offline" and "Viva feedback" cells in `W6-States` |
| Who sees it | Learner (any workspace, online only) |
| Route | `/w/:wid/viva/:packId` (focus layout, no dock) |
| Wave · priority | 6 · Could (from the feature map: Voice viva) |
| Purpose | Key-screen design. A live spoken oral exam with the cloud (Live API): the examiner asks, the learner answers aloud or types, captions are always on, and feedback comes at the end. Online only and labelled so before it starts. Still to decide in the build session: the start screen (mic permission, what is sent to the cloud, Start), session length and question count, reconnect after a dropped connection, examiner voice and volume controls, phone and tablet layouts. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card badge tooltip item alert empty textarea field label spinner`. Hand-built: RunHint, live transcript log, level meter, StreamText, MasteryMeter. |

**Layout regions**
- Desktop (`W6-Viva`): focus layout (status bar, no dock). Stage max 820 px. Header: overline "Voice viva · Cardiac output", h1 "Spoken practice", RunHint "Online only · uses the cloud" on the right. Centre card: viva icon (72 px circle), current question in reading type at 20 px, listening status with level meter, then "Pause", "Type my answer instead" (keyboard icon) and "End viva" (ghost). Below: "Live transcript" card with "Captions are always on" and alternating "Examiner:" / "You:" lines.

**Components**: Button, StreamText (status), RunBadge, RunHint, RubricResult (feedback), MasteryMeter, EmptyState, TextArea. Screen-specific: live transcript card (log), level meter.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Listening | Learner's turn | "Listening to your answer…" with level meter. |
| Typing | "Type my answer instead" pressed | Microphone stops. A TextArea labelled "Your answer" opens in the same turn with "Send answer" (primary); the button becomes "Speak my answer instead" (new, not on a board). The typed answer appears in the transcript as a "You:" line. |
| Paused | "Pause" pressed | Audio stops both ways; button becomes "Resume" (new, not on a board). |
| Offline | Opening viva with no network | Empty state: heading "Voice viva needs the internet", text "It's a live spoken conversation with the cloud. Practise with cards or teach-back on this device until you're back online.", button "Teach it back instead". |
| Feedback | Viva ended | "How it went" with RunBadge "Cloud", feedback text, MasteryMeter with note, e.g. "Cardiac output stays at Practising". |
| Allowance reached | Over the cloud allowance | Banner "Voice viva is paused until 1 December" / "Your workspace has used this month's cloud allowance. Ask your teacher if you need it sooner." (new, not on a board; pattern from the W6-States allowance banner). Start is disabled. |

**Copy**
- RunHint in the header: "Online only · uses the cloud".
- Buttons: "Pause", "Type my answer instead", "End viva".
- Sample question: “A patient's heart rate doubles during exercise but their cardiac output only rises by half. What must have happened to stroke volume?”
- Transcript card: heading "Live transcript", note "Captions are always on", region name "Viva transcript", labels "Examiner:", "You:".

**Keyboard**
- Tab: "Pause", "Type my answer instead", "End viva", transcript. Escape does not end the viva; "End viva" does (new, not on a board).
- In the typed answer, Enter is a new line and Ctrl+Enter sends (new, not on a board).

**Acceptance criteria**
- [ ] The viva never starts on page load; examiner audio starts only after the learner starts the session.
- [ ] "Online only · uses the cloud" is a RunHint (cloud glyph and text), not a tag or a RunBadge; the only RunBadge is on the feedback result.
- [ ] "Type my answer instead" is visible and reachable by Tab on every turn; a learner can complete the whole viva by typing, with no microphone.
- [ ] Captions are on from the first word and cannot be turned off; both sides are transcribed, and the examiner's question is shown as text before listening starts.
- [ ] The transcript card has `role=log`, `aria-live=polite` and the name "Viva transcript"; each new turn is announced once.
- [ ] Offline, the empty state shows and nothing tries to connect.
- [ ] Allowance reached shows the banner and nothing connects.
- [ ] Feedback carries RunBadge "Cloud".
- [ ] Pause stops recording and playback immediately.
- [ ] Under `pointer: coarse`, "Pause", "Type my answer instead", "End viva" and "Send answer" are at least 44 px.
- [ ] At 320 px wide the header RunHint wraps under the title, the three buttons wrap, and the transcript reflows with no horizontal scroll.
- [ ] With forced colours on, the RunHint glyph and text, the level meter and the RunBadge stay visible.
- [ ] Under reduced motion the level meter is static.

### S7.1 Hybrid Lab

| | |
|---|---|
| Boards | `W7-Lab`; the entry link "How this was measured" sits under Measured speed on `W4-Usage` |
| Who sees it | Workspace Owner and Admin, through Usage. A demo and judging surface, not a customer feature. Demo access for judges is undecided. |
| Route | `/w/:wid/usage/lab`, reached from Usage (`/w/:wid/usage`) by the "How this was measured" link. Usage has no tabs. |
| Wave · priority | 7 · Should (from the feature map: Hybrid Lab benchmark) |
| Purpose | Key-screen design. A demo and judging page that shows how the figures on Usage were measured. It is not a customer feature. Runs the same tasks on this device and in the cloud over a fixed corpus of 3 sample courses and shows each eval-threshold bar (grading agreement, handwriting, hints that give the answer, first on-device word when warm), the share of tasks on device, latency and estimated cost. Every number comes from a Lab run; nothing is typed in. Still to decide in the build session: the empty state before the first run (the board's banner shows placeholders), run progress and cancel, per-run detail, the export format for charts, the quiz-quality and Hydrogen vs Argon comparison views from PLAN.md §7, phone and tablet layouts. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card alert table chart spinner`. Hand-built: below-target marker on stat tiles. |

**Layout regions**
- Desktop (`W7-Lab`): owner shell, Usage current. Stage wide. Page head "Hybrid Lab" with sub line and actions "Run benchmark" (primary, play icon) and "Export charts" (download icon). Under it a "Back to Usage" link (ghost, small). Neutral banner. Six stat tiles in a four-column grid (two rows). Two columns: "Latency by task" grouped bar chart with a legend (On device, Cloud) and tasks Hint, Explain, Grade, Plan, Classify; "Runs" table (Corpus, Task, Status).

**Components**: Button, Link, Banner, Stat, Table. Screen-specific: page head, grouped bar chart in the device and cloud RunBadge colours, quality-bar note on tiles.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| No runs yet | First visit | Banner "How the figures on Usage were measured" / "A demo and judging page, not a customer feature. Every number comes from a Lab run; placeholders until the first run." Tiles show "[run]"; chart bars faded. |
| Running | "Run benchmark" pressed | Runs table rows "Waiting", "Running" (spinner), "Done". |
| Results | Run finished | Tiles show measured values; chart draws measured bars. |

**Copy**
- Sub line: "The same tasks on this device and in the cloud, over a fixed set of 3 sample courses."
- Link: "Back to Usage". Entry link on Usage, under Measured speed: "How this was measured".
- Tiles (label / note): "Grading agreement" / "Device vs cloud, same answers · target 80% or more"; "Handwriting read correctly" / "Steps read right · target 85% or more"; "Hints that give the answer" / "Target 0%"; "First on-device word, warm" / "Target 3 s or less"; "Tasks on device" / "Share of study interactions"; "Est. cloud cost per learner" / "Hybrid vs cloud-only".
- Chart name: "Grouped bars: latency per task on device and in cloud. Placeholder shapes until a run."
- Quality bars (from the `eval-thresholds` claim): on-device grading agrees with cloud grading at least 80% of the time; handwriting is read correctly at least 85% of the time; hints never give the final answer; the first on-device word arrives within 3 seconds on a capable device when warm, with a status message within 0.4 seconds.

**Keyboard**
- Tab: "Run benchmark", "Export charts", "Back to Usage", tiles, chart (one stop, accessible name), table.

**Acceptance criteria**
- [ ] No number on the page is hard-coded; every value comes from a stored Lab run, and placeholders show until one exists.
- [ ] Four tiles show the four `eval-thresholds` bars with these exact targets: grading agreement 80% or more, handwriting 85% or more, hints that give the answer 0%, first on-device word when warm 3 s or less on a capable device. A result below its bar is marked with an icon and a word, not colour alone.
- [ ] Usage has no "Overview" or "Hybrid Lab" tabs. Its "How this was measured" link under Measured speed opens `/w/:wid/usage/lab`, and "Back to Usage" returns to `/w/:wid/usage`.
- [ ] The banner says the page is a demo and judging page, not a customer feature.
- [ ] Every cost figure says "Est." or "estimated".
- [ ] The chart has a text alternative (accessible name plus a data table or summary).
- [ ] Device and cloud series use the RunBadge colour pair and are also told apart by legend text.
- [ ] Under `pointer: coarse`, actions and "Back to Usage" are at least 44 px.
- [ ] At 320 px wide the tiles go to two columns under 880 px and one column under 560 px of stage width (container query), the chart and runs table stack, and the table scrolls inside its own focusable wrapper; the page itself has no horizontal scroll.
- [ ] With forced colours on, the chart bars (told apart by legend text, not hue alone) and the below-target marker stay visible.

### S7.2 Chrome extension side panel

| | |
|---|---|
| Boards | `W7-Extension`, `W7-Extension-States` |
| Who sees it | Anyone with the extension. Signed out, Explain works on this device only. Quiz me and Save to library need sign-in; guest sign-in is allowed. |
| Route | `apps/extension` side panel (Chrome MV3), no routes |
| Wave · priority | 7 · Should (from the feature map: Capture from any website) |
| Purpose | Key-screen design. On any web page, the learner highlights text, then chooses Explain, Quiz me or Save to library from a small toolbar or the side panel. Uses the same account, workspaces and Kernel as the web app. Still to decide in the build session: whether the in-page toolbar is injected on every page, Quiz me flow inside the panel, workspace and pack choice when saving beyond Personal, offline behaviour, sign-in flow inside the panel, and keyboard access to the in-page toolbar. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card badge tooltip select toggle-group spinner`. Hand-built: in-page toolbar (`explain-bar`, injected into the host page), StreamText, side panel head. |

**Layout regions**
- Browser page with the selected sentence highlighted and a floating toolbar ("Learning tools": Explain, Quiz me, Save to library) under it.
- Side panel (400 px on the board): head with the product mark, heading "Explain", close button. Body: the selected text as a quote, StreamText answer with "Simpler", "Example" and RunBadge; card "Quiz me" with "Start"; card "Save to library" with a "Save to" select and "Save" (primary).

**Components**: Panel, StreamText, RunBadge, Select, Button, IconButton. Screen-specific: in-page toolbar (`explain-bar`).

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Explaining | Explain chosen | StreamText "Thinking on this device…", then the answer with RunBadge "On this device". |
| Not signed in | Side panel opened first time | "Sign in to save what you find" / "Explain works on this device without an account. Sign in, or continue as a guest, to quiz yourself and save to your library." with "Sign in". |
| Signed out, no local model | Explain chosen, signed out, and this browser can't run the on-device model | "Sign in to explain this" / "This browser can't explain on the device. Sign in, or continue as a guest, and explanations use the cloud." with "Sign in" and "Continue as a guest". Nothing is sent to the cloud. |
| Nothing selected | Panel open, no selection | "Highlight text on the page" / "Then choose Explain, Quiz me or Save to library. Or press Alt+E." |
| Cloud only here | Signed in (or guest), browser without the on-device model | Answer with RunBadge "Cloud". |
| Offline, no local model | No network and no model | "You're offline. This will run when you're back online." with RunBadge "Will run when online" (new for this screen; README copy). |

**Copy**
- Quiz card: "Quiz me" / "3 quick questions on this passage, written on this device." / "Start".
- Save card: "Save to library" / "Adds this passage to a pack in your Personal workspace." / select "Save to" / "Save".
- Close button: "Close side panel".

**Keyboard**
- Alt+E explains the current selection. In the panel, Tab moves through the answer actions, Quiz "Start", "Save to", "Save". Escape stops streaming.

**Acceptance criteria**
- [ ] Every AI answer in the panel shows a RunBadge; signed in (or guest) on Chrome without the on-device model, it shows "Cloud".
- [ ] Signed out, Explain runs on the device only and never calls the cloud. With no local model it shows "Sign in to explain this" with "Sign in" and "Continue as a guest"; after either, explanations use the cloud.
- [ ] Signed out, Quiz me and Save to library ask for sign-in; guest sign-in is accepted.
- [ ] Saving goes to the selected workspace pack and appears in the web app after sync.
- [ ] Panel answers are `aria-live=polite`; the panel reflows at 200% zoom with no horizontal scroll.
- [ ] With forced colours on, the page selection, the in-page toolbar's focus ring and the RunBadge border stay visible.

### S7.3 Android

| | |
|---|---|
| Boards | None |
| Who sees it | Nobody yet. The Android app is not designed now. |
| Route | Future Android app, no web routes |
| Wave · priority | 7 · Could (from the feature map: Android app and share capture). Not designed now. |
| Purpose | Not designed now. Phones use the phone web app. The phone layouts in this document are phone web layouts and show cloud and queued states only, with no on-device tutoring. If an Android app is built later, its on-device route is the Firebase AI Logic Android SDK, not ML Kit. Share-sheet capture has no board. |
| shadcn/ui | None. |

**Layout regions**
- Phone: the phone web layout of each screen (bottom dock, sheets for side panels). No Android layouts.

**Components**: None designed. Not designed: Material share-sheet target.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Share capture | Learner shares into the app from another app | Not designed. |

**Copy**
- Unsupported-device copy for phones and other devices without offline tutoring: "Everything works while you're online. Offline tutoring needs Chrome on a capable desktop or laptop."

**Keyboard**
- Same as the phone web layouts.

**Acceptance criteria**
- [ ] No screen or copy promises on-device tutoring on Android phones.
- [ ] On phone web, every AI result shows "Cloud" online or "Will run when online" offline; "On this device" never appears on a phone.
- [ ] Any future Android work names the Firebase AI Logic Android SDK as the on-device route, not ML Kit, and is specified and reviewed before it is built.

## Wave 7 · Live rooms

### S7.4 Live rooms: live group quiz

| | |
|---|---|
| Boards | `W7-Live-HostLobby`, `W7-Live-HostQuestion`, `W7-Live-HostReveal`, `W7-Live-HostFinal`, `W7-Live-Join`, `W7-Live-PLobby`, `W7-Live-PQuestion`, `W7-Live-PReveal`, `W7-Live-PFinal`, `W7-Live-States` |
| Who sees it | Host: Teacher (or Owner/Admin who teaches). Participants: Learners in the batch (from Today), and anyone else who scans the room's QR code or opens its join link. Up to 40 people per room |
| Route | Host `/w/:wid/live/:roomId` (focus layout); participant `/w/:wid/live/:roomId/play`; join link `/live/:token`, e.g. `learn.example/live/k7Qp…` (signs in first if needed; separate from workspace invite links at `/join/…`). Started from Assignments, Batches or a pack's Practice tab ("Start a live quiz") |
| Wave · priority | 7 · Could (feature map: "Live group quiz"; approved by the owner on Firebase Realtime Database) |
| Purpose | A teacher runs a timed multiple-choice quiz from a pack with the whole batch at once; everyone sees who's in the room, answers on their own device, and the results are saved as normal practice. |
| shadcn/ui | `pnpm dlx shadcn@latest add button card avatar badge progress table item toggle-group select switch field input sonner alert-dialog` · Hand-built: presence grid, countdown ring, answer-distribution bars (or `chart`) |

**How it works (Firebase).** Presence and room state live in Firebase Realtime Database: `/rooms/{roomId}` holds the question index, phase (`lobby`, `question`, `reveal`, `final`, `ended`), timer end time and host id; `/rooms/{roomId}/presence/{uid}` uses `onDisconnect()` to mark people away; answers go to `/rooms/{roomId}/answers/{q}/{uid}`. Questions come from the pack's question bank (multiple choice only), are marked exactly on the host's client, and nothing calls the Kernel, so no RunBadge appears anywhere on these screens. When the room ends, each participant's client writes their answers as ordinary study events to their own event log, so mastery and cards update as if they had practised alone. Rooms are deleted from Realtime Database 24 hours after they end. Joining is by Today, the join link or its QR code only; there is no typed room code. Each room holds up to 40 people. The free plan allows 100 simultaneous Realtime Database connections in total, across all rooms (new, not on a board); reaching it shows "Live rooms busy".

**Layout regions**
- Host desktop (focus layout, no dock): live bar (Live tag, quiz title, sync chip or "N here", End room); stage with the lobby (`split`: join link with Copy link, 160 px QR code and presence on the left; settings and Start on the right), the question (stem in the reading face at 35 px, 2 × 2 options, answers-in bar, Skip and Reveal), the reveal (distribution and explanation side by side), the final leaderboard (table, To review card, Saved to progress card, Close room).
- Participant phone (focus layout, no dock): live bar (Live tag, title, people count or own rank); stage with the lobby, the question (stem, four full-width options, locked-in status), the reveal (result card, explanation), the final (rank, top 4, saved card, Back to Today).
- Participant desktop and tablet use the same stage centred at 720 px.
- Join: a "Live now" card at the top of Today for learners in the batch; anyone else uses the join link or QR code. No room-code field.

**Components**: Button, Card, Avatar (presence), Badge (Live tag, Correct tag), Progress (answers in, distribution), Table (leaderboard), List (phone leaderboard), QuestionCard options, Select, Switch, QR code, Toast, Banner, EmptyState, StatusBar sync chip, ConceptChip.

**States**

| State | Trigger | What shows (exact copy in quotes) |
|---|---|---|
| Host lobby | Teacher starts a live quiz | "Live quiz · Batch 8B", title, "8 questions from Linear equations · 30 seconds each", "Join link" `learn.example/live/k7Qp…` (sample) with "Copy link", "Learners in Batch 8B see it on Today. Anyone else scans the QR code or opens the link.", 160 px QR code with "Scan to join", "Who's here" with "**14** of 20 in Batch 8B · up to 40 per room", "Names appear as learners join. Learners who lose their connection stay in the list, marked “Reconnecting”.", Settings (Questions, Time per question, "Show names on the leaderboard" / "Off shows initials only"), "When the room ends, everyone's answers are saved as normal practice in their progress.", "Start quiz", "Close room" |
| Join from Today | A live room is open for the learner's batch | Card: "Live now" · "Riya Kapoor" · "Live quiz: Two-step equations" · "14 people here" · "Join live quiz". No code field |
| Participant lobby | Joined before start, from Today, the link or the QR code | "Live quiz · Batch 8B", title, "You're in", "Waiting for Riya to start. 8 questions, 30 seconds each.", "**14** here", avatars and "and 6 more", "Leave room" |
| Question (host) | Host presses Start quiz or Next question | "Question 3 of 8", countdown ring "0:18" (role `timer`), stem, options A–D, "**14** of 14 answered" with a bar, "Skip question", "Reveal answer" |
| Question (participant) | Same | "Question 3 of 8", countdown, stem, options; after choosing: "Answer locked in. You can change it until the timer ends." |
| Time's up, no answer | Timer ends before the participant answers | "Time's up" · "The answer was x = 6. You'll see this one again in your cards." |
| Reveal (host) | Host presses Reveal answer, or the timer ends and every answer is in | "Question 3 of 8 · answer", "14 answered", "How the room answered" with a bar per option, the correct one tagged "Correct" (icon and word, never colour alone), "Show as a table", "Why x = 6" with the pack's explanation, the most common wrong choice ("3 learners chose x = 2: they added 7 before collecting the x terms on one side."), "Next question in the batch's weakest concept", "Next question" |
| Reveal (participant) | Same | Correct: "Correct" · "+90 points · 3 in a row". Wrong: "Not this time" · "The answer was x = 6." (new, not on a board). Then the explanation and "Waiting for the next question…" |
| Final (host) | Last reveal, then Next | "Live quiz finished", "14 learners · 8 questions · average 5.6 correct", leaderboard (Rank, Learner, Points, Correct), "To review" · "Fewer than half the room got these right:" with weak ConceptChips, "Assign extra practice", "Saved to progress" · "Everyone's answers count as practice for their mastery, the same as studying alone.", "Close room" |
| Final (participant) | Same | "Live quiz finished", "You came 3rd", "690 points · 6 of 8 correct", top 4 with "(you)", "Saved to your progress" · "The 2 you missed are now in your cards.", "Back to Today" |
| Live rooms busy | A connection is refused because the plan's total limit across all rooms is reached | "Live rooms are full right now" · "Up to 100 people can be connected to live rooms at the same time. Try again in a few minutes, or ask your teacher to send this quiz as practice instead." · "Try again" |
| Host left | Host presence is away for more than 10 seconds | "Riya left the room" · "The quiz is paused. If Riya doesn't come back within 2 minutes, the room ends and your answers so far are saved to your progress." · "Leave room". The timer pauses. If the host returns, the question resumes with the remaining time |
| Reconnecting | Participant's connection drops | Banner: "Reconnecting…" · "Your answers so far are safe. You'll rejoin at the current question." |
| Offline | Opening a room with no network | "Live quizzes need the internet" · "Everyone answers together in real time. Practise this pack on your own until you're back online." · "Practise on my own" |
| Link not valid | Link to an ended or unknown room | Alert card: "This live quiz link isn't valid" · "The room may have ended. Ask your teacher to share the link or QR code again." |
| Room is full | The 41st person joins a room | "This room is full" · "A live room holds up to 40 people. Ask your teacher to open a second room." |
| Joined late | Joined after question 1 | "You joined at question 4 of 8. Earlier questions don't count against you." |
| Room ended | Host closes the room | Toast: "Room ended. Your answers are saved to your progress." |
| End room confirm | Host presses End room mid-quiz | AlertDialog (new, not on a board): "End the quiz now?" · "Answers so far are saved to everyone's progress. You can't reopen this room." · "Keep going" (autofocus) · "End quiz" |

**Copy** (not already above)
- Live bar: "Live", "Two-step equations", "End room" (no room number)
- Host lobby: "Join link", "Copy link", "Scan to join"
- Settings labels: "Questions", "Time per question"
- Leaderboard caption (screen readers): "Leaderboard"

**Keyboard**
- Host: Space or Enter on the focused primary button advances (Start quiz, Reveal answer, Next question). Skip is a normal button.
- Participant: arrow keys move between options (radiogroup with roving tabindex), A–D choose while the options have focus, Enter confirms. The timer is announced at 10 seconds and 5 seconds through a polite live region.
- Escape on the host opens the End room confirm only from the live bar's End room button, never by itself.

**Acceptance criteria**
- [ ] Presence uses Realtime Database `onDisconnect()`. A participant who disconnects shows as "Reconnecting" to the host within 10 seconds and is removed after 2 minutes.
- [ ] The room's phase, question index and timer end time come from Realtime Database. Every client's countdown is computed from the shared end time, not local timers, so all clients agree within one second.
- [ ] Answers can change until the timer ends. After the end time, writes to that question's answers are rejected by database security rules.
- [ ] Only the host (the room's `hostUid`) can change the phase or index. Security rules enforce this, and participants can write only their own answer and presence.
- [ ] When the room ends, each participant's client writes its answers as study events (source `live`) to its own event log, and mastery and cards update. Offline participants write them on reconnect.
- [ ] No Kernel call is made on these screens, and no RunBadge or RunHint is shown.
- [ ] A refused connection at the plan's total limit shows the "Live rooms busy" state ("Live rooms are full right now" with Try again). It never shows a blank screen or a raw error.
- [ ] A room admits at most 40 people. The 41st sees "This room is full" and is not added to presence.
- [ ] There is no room-code field anywhere. Learners join from Today, the join link or the QR code, and the QR code opens the same `/live/…` link. An ended or unknown link shows "This live quiz link isn't valid".
- [ ] Live join links use `/live/…` and never collide with workspace invite links at `/join/…`.
- [ ] If the host is away for more than 10 seconds, every participant sees "Riya left the room" with the timer paused. After 2 minutes the room ends and answers are saved.
- [ ] The correct option in the reveal is marked with an icon and the word "Correct", not colour alone. The distribution has a table view.
- [ ] With "Show names on the leaderboard" off, the leaderboard shows initials only.
- [ ] Host screens reflow at 1024 px and 834 px. Participant screens work at 320 px with options at least 56 px tall.
- [ ] Every control is at least 44 px under `pointer: coarse`.
- [ ] The countdown has `role="timer"`, and announcements at 10 and 5 seconds are polite. Reduced motion stops the ring animation, and the number keeps counting.
- [ ] End room asks for confirmation (AlertDialog) with focus on "Keep going".
- [ ] Rooms are deleted from Realtime Database 24 hours after they end.

## Wave 8 · As built in `apps/app` (MD-292)

The sections above were written for `apps/web` (workspace routes, `/w/:wid/...`). `apps/app` is the app that ships, with flat routes and a different set of screens. This wave records each screen **as it behaves today**: its route, its states with the wording on screen, and what differs from the section above. Where a screen's behaviour looks wrong or two screens disagree, it is listed as a **Flag**, not written down as the intended behaviour. The owner decides each flag.

Shared behaviours that every screen below relies on:

- **Where AI ran.** Every AI result carries a route chip: "Device" or "Cloud" (a result the cloud gave after the device could not is marked "moved from device"). Offline with no usable model, work either waits ("Waiting for a connection", with Cancel) or is refused with a plain reason; each screen says which.
- **Announcements.** One polite region (`#sr-status`) in the shell speaks status changes once. Streamed answers are not live regions: the start and end are announced ("The tutor is working on it." then "The tutor has answered."). Toasts are polite and have a close button; short confirmations use the default time, and notices about the person's own work (not sent, removed, kept back) stay 15 seconds.
- **Offline notice.** Before something that needs the cloud, while offline, a status line reads "You are offline. <Doing> needs a connection. <What happens next>". Online, with a waiting task that is not kept on this device, it reads "A waiting task is not kept on this device: it is lost if you close this tab." Used on Tutor ("Answering from the cloud ... Your question is saved and runs when you are back online."), Library ask, New course ("Building units ... You can still add the course now and build a unit when you are back online."), a course's unit build ("Building a unit ... It is queued and builds when you are back online."), and Add source ("Importing from the web ... It waits and runs when you are back online (see the Jobs tray).").
- **Phones** use the cloud (no on-device model). Chrome version and flag steps never apply to a phone.

### S8.1 Welcome and the Gemma 4 check

| | |
|---|---|
| Who sees it | Anyone, signed in or not. The bare address `/` opens it until the visitor has chosen once; deep links are never redirected. |
| Route | `/welcome` (replaces S1.3 "Guest start" for the first visit) |
| Purpose | Say what the product is, let the visitor try it as a guest or sign in, and say plainly whether this browser can run Gemma 4 on the device. |

**Choices:** "Continue as guest" and "Sign in" (top bar and twice in the page). Either remembers the choice on this device; after it `/` goes straight to Home. "See the welcome page again" is in Settings.

**Sections:** hero with a prompt box and the route demo; "How it works" ("Three steps, no setup."); "Hybrid AI" ("Two models, one tutor.") containing the Gemma check; "What you get"; "Privacy"; "Questions"; closing call to action ("Start with a syllabus.").

**The Gemma check** (a status region labelled "Gemma 4 on this browser"; it reads Chrome's availability only and downloads nothing):

| State | Trigger | Headline and line |
|---|---|---|
| Phone | A phone | "This phone uses the cloud" / "The on-device model runs in Chrome on a laptop or desktop. Everything still works here through the cloud." |
| Checking | Availability not known yet | "Checking this browser…" / "Looking for Chrome's built-in model." |
| Ready | Model on this device | "Gemma 4 is ready on this device" / "The tutor can answer here, with no connection." |
| Downloading | Model downloading | "Gemma 4 is downloading" / "Open Lab, Device to follow the download." |
| Can run it | Model downloadable | "This browser can run Gemma 4" / "The model is not on this device yet. Continue, then open Lab, Device and choose Set up offline tutoring (20 GB of free disk is needed to install it)." |
| Not Chrome | Other browser | "Gemma 4 needs Chrome" / "This is not Chrome. The app works here through the cloud; for the on-device half, open it in desktop Chrome 158 or later." with the steps below |
| Chrome too old | Chrome older than 158 | "Chrome <n> is too old for Gemma 4" / "Update to Chrome 158 or later. Until then the app works through the cloud." with the steps |
| Flags off | Chrome 158 or later, model not available | "Gemma 4 is not switched on in this Chrome" / "The on-device flags are off. The app works through the cloud until they are set." (or, when the API exists: "Chrome has the model API, but the model is not available yet. Check the flags below, restart Chrome, and try again.") with the steps |

"How to switch it on" (a disclosure shown for the last three): 1 "Use desktop Chrome 158 or later." 2 "Open chrome://flags and set the flags listed below." 3 "Restart Chrome and open this page again." 4 "Open Lab, Device in the app and choose Set up offline tutoring. It needs 20 GB of free disk to install the model." then the flag list `gemma4-for-built-in-ai: Enabled`, `prompt-api-multimodal-input: Enabled`, `prompt-api-sampling-mode: Enabled`, `decisions-api: Default`.

**Keyboard and screen reader:** skip link; the check is one status region whose text changes in place, so a change is announced once; the disclosure is a native details element. No reflow problem at 320 px.

Chrome 158 is one constant (`MIN_CHROME`) used here and in Lab, Device. The size wording follows the tracked claim: 20 GB of free disk to install the model, about 3 GB of GPU memory recommended.

### S8.2 Route error ("That screen didn't load")

| | |
|---|---|
| Route | Shown inside the shell in place of any screen that throws or whose code fails to load (an update while the app was open, a lost connection). The rail and top bar stay. |
| Copy | Heading "That screen didn't load". "Check your connection and try again. Your work on this device is safe." Buttons "Reload" and "Go to Home". |
| Behaviour | Focus moves to the heading on arrival (so it is read and Tab reaches Reload next). Not a live alert. "Reload" reloads the page. |
| Not found | An address that matches nothing shows a separate "not found" screen, not this one. |

### S8.3 Guest-move dialog

| | |
|---|---|
| When | A guest with work on this device signs in to an account and has not already chosen to keep it for that sign-in. Replaces the whole page until answered. |
| Dialog | Heading "Bring this device's guest work into your account?" Text: "Courses, sources and progress made here as a guest. If you say no, they stay on this device, apart from your account." Buttons "Yes" and "No". |
| Keyboard | Focus starts on "No" (the choice that loses nothing). Tab cycles between the two buttons. Escape does nothing: it must not mean Yes and the question has to be answered. |
| After | "Yes" moves it ("Bringing your work into your account…", a status; "Your courses, sources and progress from this device are being added to your account. This takes a moment."). "No" keeps it apart. A failed move: "Your work could not be brought across" (alert), "Nothing was lost: your work is still on this device. Try again. If it keeps failing, this device may be short of storage space: free some up, then reload." with "Try again" (takes focus). |
| Another tab | If another tab answered first, this page reloads. |

### S8.4 Notices

| Notice | When | Wording and behaviour |
|---|---|---|
| Offline notice | Offline before a cloud task, or a waiting task not kept on this device | See the shared behaviours above. A status line, not blocking. |
| Photo removed | A Snap & Solve photo that waited in the queue over a day is removed | Toast, 15 s, closable: "A photo waiting over a day was removed. Snap it again." (plural: "<n> photos waiting over a day were removed. Snap them again.") |
| Question dropped | Snap & Solve questions from before a restart cannot be resumed | Toast: "<n> Snap & Solve question(s) from before the restart was/were dropped. Ask again to get the answer." |
| Sync: replaced | An edit here replaced another device's change (last write wins) | Toast: "Your edit to <a course / a unit / a source / a tutor chat / a tutor message / a note> here replaced a change made on another device." (several: "Your edits here replaced <n> changes made on another device.") |
| Sync: held | Edits kept back because the server has a version only a newer app can read | Toast, once per page load: "Some edits were kept on this device: a newer version of Learning OS changed them elsewhere. Update the app to sync them." |
| Sync: not sent | A held edit was replaced by the newer version after the update | "Your edit to <thing> was not sent: the newer version from another device replaced it here after the update." (several: "<n> of your edits were not sent: the newer versions from another device replaced them here after the update.") |
| Sync: too large | A record is too large to sync | "<Thing> is too large to sync. It stays on this device only." (several: "<n> items are too large to sync. They stay on this device only."), once per record per page load. |
| Fallback: cloud failed | Teach-back's cloud check fails for good and the device can do it | Status line "The cloud didn't answer. Checking on this device…", spoken once. Other progress lines: "Asking the cloud…", "The model was slow to load. Trying again on this device…", "Still checking on this device. The first check loads the model, so it takes longer…", "Comparing with the key points on this device…". |
| Tray and queue | Connection returns, queue changes, work cancelled or given up, model download | Toasts: "You're back online." and "Cancelled: <title>" (4 s); "Gave up on a waiting task after several tries: <title>. It did not run, so there is no answer for it. Ask again to try once more." (15 s, closable); one toast for the download, "Getting this device ready: <25/50/75>%" updated in place, then "Offline tutoring is ready". Spoken only: "<n> task(s) waiting", and the offline line. |

### S8.5 Classroom

| | |
|---|---|
| Who | Signed-in people (not guests). Replaces S4.1 to S4.3 and S4.9 to S4.11 for the shipped app. |
| Route | `/classroom` (a class is chosen with `?c=<id>`); `/join/:token` |
| Purpose | Run a class (teacher, admin, owner) or take part in one (learner): assign units, schedule tests, see insights, invite and manage people, set the class's AI policy. |

**Gate states:** accounts not set up in this build: "Classes need an account, and accounts are not set up in this build." Loading: a pulse block. Guest: "Share a course as a class, hand out units and tests, and see how everyone is doing. Running or joining a class needs an account, and your work stays when you sign in." with "Sign in".

**Page:** header "Classroom" with the line "Share a course as a class, hand out units and tests, and see how everyone is doing." A tab row "Your classes" (one tab per class). Read error: "Your classes couldn't be read. Try again when you're online." with "Try again". Empty: "No classes yet" / "Start one below, or join with a link your teacher sent." Always at the foot: "Name of a new class" with "Create" (toast "Class created"), and "Paste an invite link" with "Join" ("That isn't an invite link.").

**A class:** its name and the role (Owner, Admin, Teacher, Learner), the policy notice, then by role:
- **Teacher, admin, owner:** one section at a time, chosen with pill toggles (a group of buttons, one pressed): Units (Assign units), Tests, Insights, Invite, People, and Policy for admin and owner only. The section is kept in the address as `?s=`; Units is the default. "Start or join a class" is a closed disclosure at the foot (open when there are no classes yet).
- **Learner:** "Assigned to you" and "Tests".
- Everyone but the owner: "Leave this class".

| Panel | States and wording |
|---|---|
| Assign units | Choose units (chips "<n>. <title>", " · assigned" when done), "Assign <n> to the class" / "Assign to the class" / "Assigning"; toast "<n> unit(s) assigned to the class"; list "Assigned" with "No due date" or "Due <date>" and a remove ("Assignment removed"); read error "The assignments could not be read. <why>" |
| Assigned to you | "Nothing has been assigned yet. Units your teacher assigns appear here."; chips "Getting units" and "Not on this device yet"; each unit opens in Study |
| Tests (teacher) | "No tests yet. Build one from a unit's question bank and schedule it for the class."; rows "<title> · Scheduled / Open / Closed", "<n> questions · <m> minutes · <opens> to <closes>", review and remove ("Test removed") |
| Tests (learner) | "<state> · <m> minutes · <opens> to <closes>"; chip "Works offline" once downloaded; button "Open" or, once closed, "Result" |
| Invite | One link per class: "Anyone with this link who signs in joins <class>. There are no codes to type." "Invite link" field (selects on focus), copy ("Link copied" / "Couldn't copy. Select the link and copy it."), turn off or on ("Invite turned off" / "Invite turned on"), "Earlier links" with "Expires <date>"; error "Earlier links couldn't be read. Your role can't see them." or "Try again when you're online." |
| People | "People <n> · <m> learners", role, remove ("Removed"); error "The people couldn't be read. Try again when you're online." |
| Insights | See S8.7 |
| Policy | See below |
| Join (`/join/:token`) | "Join a class". Not an invite: "This doesn't look like an invite link. Ask your teacher to send it again." Accounts unavailable: "Accounts are not set up in this build, so classes are not available." Signed out or guest: "You've been invited to join a class." "Joining needs an account. Your work on this device stays when you sign in, and you come back to this invite." Error reading it: "The invite couldn't be read. Check your connection and reload." Failed joins: "This invite link isn't valid any more." / "This invite link has expired. Ask for a new one." / "This invite link has been used up. Ask for a new one." Already a member: "You're already in. Open the class". |

**Policy** (admin and owner): switches "Keep AI on devices" ("While someone works on this class (its page, its units, its course), nothing they ask goes to the cloud. AI runs on their own device or waits until one is ready."; below it "What stops working while this is on": long documents and photos need the cloud, short pasted notes still build on the device; the cloud's second look at an unsure answer and cloud-only visuals; devices without an on-device model cannot run AI for this class at all; it does not apply to anyone's own courses), "Limit cloud use per learner" (a whole number from 1 to the maximum; on-device help is never limited), "Allow sharing by link" (turning it off also stops links already shared) with "Who can create a link" ("Teachers and up" / "Admins and Owner"), "Save policy". Learners see, in the class: "This class keeps AI on your device. While you work on it, nothing you ask goes to the cloud." or "<n> cloud run(s) left today for this class. On-device help is not limited." or "You have used today's cloud runs for this class. On-device help still works."

**Keyboard and screen reader:** the class tabs are a tab list with one tab stop, arrow keys, Home and End (a tab is selected as it is reached), and a tab panel for the chosen class.

**Flags**
- "Leave this class" and "Remove" (a person) each ask first in an alert dialog (focus on the safe choice, Escape cancels): "Leave <class>?" / "You will no longer be a member of this class. You can join again with an invite link." ("Stay in the class" / "Leave"), and "Remove <name>?" / "They will no longer be a member of this class and will lose access to its units and tests." ("Keep them" / "Remove").

### S8.6 Tests: builder, taking, marks to confirm

**Builder** (`/classroom/tests/new?c=<class>`): no class chosen: "Open a class first. Classroom". Nothing to build from: "A test is built from a unit of one of your courses. Make a course first." Heading is the test's title (default "<unit> test"). Fields Unit, Title, "Spread across concepts" with "Choose for me" / "Clear", a table of questions per concept (multiple choice, numeric, written counts), a count line "<n> question(s) · about <m> minutes", Schedule (opens, closes, duration, show results), then "Questions come from the unit's question bank, so the test works offline." Multiple-choice and numeric are marked exactly, with no AI; written answers get a provisional mark on each learner's device and the teacher confirms every mark that counts. Errors: "The test has to close after it opens.", "Give the test between 1 and 600 minutes.", "This class has no learners group yet. Open the class once more and try again." Button "Schedule for the class" / "Scheduling"; toast "Test scheduled. It downloads to learners' devices before it opens."

**Taking** (`/classroom/test/:id?c=<class>`, a focused layout): loading "Opening the test"; not available "This test isn't available" / "It may have been removed, or it isn't for you."; not downloaded "This test isn't on this device yet" / "Connect to the internet to download it." Start page: chip "Downloaded · works offline", "Opens <time>" or "This test has closed", "Start test" (off until open). In the test: title, "Online" / "Offline. Answers are saved on this device.", a timer, "Exit test"; "Question <n> of <m>" (focus lands here on each question); a question strip ("Question 3, answered, flagged"); a flag toggle; options as radios; "Saved on this device"; Previous / Next / "Submit test". At 5 minutes: "5 minutes left. Answers save as you go. The test submits itself at 0:00." (once, for tests longer than 5 minutes). Dialogs "Submit your test?" ("You answered <n> of <m>. <k> flagged.") and "Exit the test?" ("Your answers so far are saved on this device. The timer keeps running while you are away, and the test submits itself at 0:00."). After submit: "Submitted"; "Your answers are sent to your teacher." or "Your answers are saved on this device. Your teacher gets everything when you are back online."; "Checking against the rubric on this device" while a written answer is marked; chip "On this device"; "You will see your result after the test closes on <date> and your teacher has confirmed the written marks." (or "Your teacher will share results with you."). Result: "Your result", "<n> out of <m>", chip "Reviewed by your teacher" or "Marked exactly", "Weakest: <concept>.", per-question marks with feedback.

**Marks to confirm** (`/classroom/tests/:id/review?c=<class>`): heading "Marks to confirm"; "Written answers, with a provisional mark from the learner's device when there is one. Confirm each one before results are released. Multiple-choice and numeric answers are already marked." Not on this device: "The test or its unit is not on this device. Connect to the internet and open this page again." Read error: "The answers could not be read. <why>" with "Try again". Per answer: "Q<n> · <m> marks", the learner's answer, "Reference answer and rubric", then either "Suggested grade <e> of <a>" with chip "On their device" and "A provisional mark never counts until you confirm a mark." or "No provisional mark. This learner's device could not mark written answers, so pick the mark yourself."; "Your mark" (radios), "Pick a mark first.", "Save and next"; toasts "Confirmed. <n> left." / "All marks confirmed". Done: "All marks confirmed" / "Learners see their results when the test window closes." or "Nothing to confirm" / "No written answers are waiting for a mark." Focus moves to the answer's (hidden) heading on each item.

On a closed test the learner's list says "View" (not "Result"). While any written mark is unconfirmed the submitted page says "Marks pending your teacher's check. Your result appears here once every written mark is confirmed." and shows no score; the result appears once the window has closed, results are on and every written mark that counts is confirmed.

### S8.7 Insights

A panel inside a class (teacher, admin, owner), not its own route. "Assign a unit first. Insights show how the class is doing on the units you assign." A unit picker; if the unit is not on this device: "This unit is not on this device, so its concepts cannot be listed. Open the course it came from on this device." No learners: "No learners have joined yet. Share the invite link." Tiles: "Started <n>/<m>" ("<k> have not opened it" or "Everyone has opened it"), "Active this week" ("Last 7 days"), "Average mastery" ("–" and "Nobody has started" when empty), "AI on devices" (a percentage, "Not enough activity yet"), "Weak concepts" ("Half of those who started are below Practising", with " · <n> haven't started" when some have not; "–" and "Nobody has practised yet" when nobody has). Before any practice: "Nobody has practised yet. Mastery appears here after learners start this unit." A heat grid of learners by concept (cells have names such as "Asha, Preload, 3 Secure"; "– not opened"), "Export" to CSV, a disclosure "Not active this week (<n>)" ("Last active <date>" / "Has not opened the unit"), and "You see mastery levels and activity. Answers and learners' notes are never shown to teachers."

### S8.8 Lab

Route `/lab` (rail; on a phone, the account menu). A hands-on page for learners (plan C13, decision D3).

- **Header:** h1 "Lab". The line under it: "Pick a concept from your units. You get an exercise to do with code, a simulation, a plot or a figure, and your answer is checked."
- **Pickers:** Unit and Concept selects, and "Set an exercise" ("Setting…" while it works). `?pack=<id>&concept=<id>` opens on that concept. Learn's "Try it in the Lab" (beside Listen, Teach it back and Practise this) adds `&start=1`, which sets the exercise at once.
- **No units:** "No units yet", with "The Lab sets exercises on the units you study. Add a course, or try a sample course from Home." and the buttons "New course" and "Home".
- **Exercise card:**
  - the exercise title, numbered steps, and one block: runnable code, a simulation, a plot or a geometry figure;
  - the question, an answer box, Check ("Checking…"), and Hint;
  - after Check: "Right: <answer>." with the explanation, or feedback that never gives the answer away. A single-number answer is checked in code, within 2%; any other answer is checked by the model;
  - "Another exercise".
- **Failure:**
  - "The exercise could not be set. Try again."
  - Offline: "Setting an exercise needs a connection. Try again when you are online."
- **Old links:** `/lab?tab=<tab>` redirects to `/settings/device?tab=<tab>`.

### S8.8b Settings, Device and cloud

Route `/settings/device`, from the "Device and cloud" section of Settings, the route sheet ("Open device and cloud") and old `/lab?tab=` links. It has a "Settings" back link, h1 "Device and cloud", and four tabs (a tab list with arrow keys and a tab panel). The page line follows the tab.

| Tab | Purpose and states |
|---|---|
| Usage | "Where your AI ran, how fast, and what the device kept off the cloud." Period group (pressed state). Loading "Loading…". Empty "Nothing has run in this period. Ask something on Home and it shows up here, with where it ran." Tiles "Stayed on this device", "Kept off the cloud", a bar (an image labelled "<n> on this device, <m> in the cloud"), "Time to the first word", "Time to the whole answer", "Why calls used the cloud", "By kind of task", the cost assumption. A development-only "Cloud routes" section and the "where it starts" switches (a radio group per kind of task, "For developers"). |
| Compare | "One prompt, on the device and in the cloud, side by side." The prompt starts as "Explain osmosis in two sentences." Two arms "On this device" / "In the cloud"; "Nothing run yet."; skipped "No on-device model is ready here, so this arm did not run."; failed "Waiting for a connection." / the error / "Stopped."; a timings table with tokens per second. |
| Benchmark | "The same tasks on both paths: marking, explaining, hints and search." Explains that it runs a fixed set on both paths, says why where the device cannot, takes a few minutes and uses the cloud. "Run the benchmark" / "Run again" / "Running…", Stop, a progress bar, error "The run stopped before it finished.", a results table (marks within one of a person's, agreement, hints that gave the answer away, search right passage first, search without any model), and "What did not run". |
| Device | "Is this device ready to tutor offline?" Checks for Browser, On-device model API, Free space, Model and Speed, each OK / Needs attention / waiting; "Set up offline tutoring" when downloadable or after an error ("There is not enough free space for the model." / "The download stopped. You can try again."); "Everything still works without the model: the cloud does the work. With it, hints, grading, flashcards and short answers run here, offline and private." |

The Device checks use the same Chrome 158 and size wording as /welcome (S8.1): Browser is OK from Chrome 158; Free space is OK from 20 GB, with "Installing the model needs 20 GB of free disk; about 3 GB of GPU memory is recommended."

### S8.9 Snap & Solve

Route `/snap`. Purpose: a photo or a typed question becomes hints that stop before the answer; a worked solution is cloud-only and only on request. Lead: "Hints stop before the answer. A worked solution uses the cloud, only if you ask."

| State | What shows |
|---|---|
| Start | "Take photo", "Upload", and below them "Or type the question": a text area that is always there (no placeholder text, so nothing shifts when it opens), "Get hints" and a "Speak the question" microphone beside it. "Reading…" while a photo opens; a file that will not open: "That file would not open. Try another photo, or type the question." |
| Reading | "Reading the question on this device…" (device ready, not a phone) or "Asking the cloud…" |
| Waiting | Offline: chip "Waiting for a connection", "You are offline. This runs when you are back online." (phone: "Reading a photo uses the cloud on this phone, so it runs when you are back online."), Cancel. |
| Could not read | "That photo was not clear enough to read. Try again with the question flat and well lit, or type it." / "Reading a photo needs a connection on this device. Type the question to get hints now, or try again online." / "Device-only is on, and this device cannot read photos yet. Type the question instead." / "That photo could not be read. Try again, or type the question." with buttons to start over or retry. |
| Question | "We read this as" (photo) or "Your question", editable. |
| Hints | "Hints" with "Writing on this device…" or "Asking the cloud…"; "Hints stop before the answer. Still stuck? See the full worked solution." (device-only: "Hints stop before the answer." and "Device-only is on, so worked solutions are off.") |
| Worked solution | "Show worked solution" with chip "Cloud"; "Asking the cloud for a worked solution, then checking it by running the calculation…"; offline "Waiting for a connection" with Cancel; failed "That did not work. Try again." |
| Allowance | "Today's cloud allowance is used up, so worked solutions are paused. Hints on this device still work." |

Photos waiting over a day are removed with a notice (S8.4).

### S8.10 Listen and Audio overview

**Listen** (a tab of a unit, `/study/:unit/listen`): "<unit> · Listen"; a list of this unit's audio lessons ("No audio lessons yet" / "Make one below: a narrated lesson, or a short talk between two teachers, for any concept of this unit."); a player with "On this device, plays offline · <length>"; "Make an audio lesson" with a concept picker, "Kind" (Narrated: "One teacher explains it." / Two voices: "Two teachers talk it through."), "Written from the unit's own words, spoken once by the cloud, then kept here.", "Make audio lesson" / "Making…", Stop, chip "Cloud", status "Saved on this device. It plays offline." and "The audio lesson is ready." (spoken). Removing a lesson asks first: "Remove <title>?" / "The audio is deleted from this device. You can make it again, which uses the cloud." ("Keep it" / "Remove").

**Audio overview** (`/audio`, `/course/:id/audio`): "Audio overview": "A talk through a whole unit, from what the unit says. For one concept, open a unit and choose Listen." (Listen says the reverse: "One concept at a time. For a talk through a whole unit, open Audio overview.") Kind buttons are in the same order on both: Narrated, Two voices. Kind and length choices, "Play all"; "No built units yet. Build a unit first, then come back to listen to it."; per unit: make, play, stop, delete ("Delete the overview of <unit>"), with an error line.

**Decision (MD-436 audit):** keep both, told apart by scope: Listen is one concept of a unit, Audio overview is a whole unit; each page points to the other. Merging them (one Listen page with a "Whole unit" choice) is the better end state but needs the pack and course stores joined, so it is not done now. (The two make lessons by different routes; S6.1 describes one Listen.) Deleting a lesson or an overview has no confirmation. Deleting a lesson or an overview asks first ("Remove <title>?" / "Delete the overview of <unit>?").

### S8.11 Teach-back

Route `/study/:unit/learn/:concept/teach-back`. Overline "Teach it back"; the prompt as the heading; "Your own words. It is checked against the unit's key points, for ideas only, not style." Answer with Type, Write or Speak (a radio group; arrows move between them). The check button, "Check", with the microphone beside it, is off below the minimum word count: "Write at least 5 words to check it." The line under it says where it will run: "Checked on this device." / "Checked in the cloud: this device has no model ready." / "Checked in the cloud: this device has been slow to answer." (a slow device sends interactive work to the cloud, which falls back to the device if the cloud does not answer) / "You are offline. It is checked when you are back online." / "Not available here right now."

| State | What shows |
|---|---|
| Checking | Progress line (S8.4), announced once per change |
| Queued | "You are offline. This runs when you are back online. Your explanation is saved on this device." chip "Waiting for a connection", Cancel |
| Cannot run | "Today's cloud allowance is used up, so this cannot be checked yet." / "You are offline and no model on this device is ready to check it." / "Device-only is on, and the model on this device is not ready." with Edit |
| Failed | "That did not work. Your explanation is saved." with Try again |
| Checked | "Your explanation" (with how it was given), "What you covered" (focus lands here), every key point as covered or missed (a missed point shows "Key point <n>" with "Show this key point"), a route chip, "Check with the cloud" when the device was unsure ("The cloud cannot check it here right now." if not reachable), and "One question for you" with the follow-up, "Add your answer to your explanation, then check again." and a Skip |
| Concept missing | "That concept is not in this unit" with "Back to the unit" |

### S8.12 Jobs tray and Settings

**Jobs tray** (top bar): a button with a running count; a sheet "Running and waiting" (each job: title, chip Cloud / Device / Auto, a progress bar named by the job, "Retry <job>" when failed); "Stopped" (failed jobs, in view, with Retry) and "Finished, last 24 h (n)" (done and cancelled, collapsed by default); one short intro line ("Runs while the app is open. If you close it, it carries on from where it stopped."); empty: "Nothing running. Builds and imports show up here." On a phone the button is an icon with the running count. Opened from a button; closing returns focus to it. A unit being built shows the named steps (Study brief, Outline, Sections n of m, Diagrams, Saving) on its course card (design system 5.4).

**Settings** (`/settings`): Motion (Full: "Springs, reveals, the route beam and streamed text."; Reduced: "Short fades only. No movement, blur or loops."; Off: "Everything appears at once."; "Your system asks for reduced motion, so Learning OS is using <level> motion."), Theme (light, dark), Account ("You are using a guest session. Your work stays on this device." with a "Sign in to keep it" link for a guest / "Signed in." / "Firebase is not configured for this build, so everything stays on this device."), About ("See the welcome page again").

### Screens in the sections above that also changed

- **Notes (S3.11):** updated in place for the shipped screen (course and unit grouping, inline New note, "Open Study").
- **Practice, Cards, Progress, Today, Library, New course and Home** are built, with states close to their sections; their route names differ (flat routes, `/study/:unit/...`). A line-by-line comparison of those is a follow-up, not part of this wave.
