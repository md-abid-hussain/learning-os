# Approved design (Nov 28, 2026)

**Status:** approved by the owner on Nov 28, about 10:40 IST ("Approve, build it"). This file replaces every earlier visual rule: `design-direction.md` §3 to §5 and §12, PR #379's highlighter, the Instrument Serif display type, the spotlight cards and the stagger reveals.

**Mockups:** the owner's Design canvas, https://claude.ai/artifact/YQbXbbT89PmNkReqfDPRsE (private to the owner's account). Everything needed to build is written below, so the canvas is a reference, not a requirement.

**Owner's rules, in their words:**
- pixel perfect and standard;
- responsive: nothing squeezed side by side;
- no icon-only sidebar: a drawer with labels;
- no course list in the sidebar;
- little animation;
- short text, not AI-verbose;
- the reading style of the Markdown component stays exactly as it is.

The references are Linear (structure, density) and Resend (restraint).

Desktop and tablet are in scope; phone is not.

## 1. Tokens

The token names stay; only their values change, so screens written against them pick up the new look.

| Tailwind name | Role | Light | Dark |
|---|---|---|---|
| `paper` | page behind the panel, sidebar | `#F6F6F7` | `#0A0A0C` |
| `surface` | the main panel, popovers, cards | `#FFFFFF` | `#121316` |
| `surface-2` | subtle fill: hover, active nav row, table headers, segmented track | `#F1F2F4` | `#1A1B1F` |
| `line` | every border and divider | `#E3E4E8` | `#24252B` |
| `ink` | text; primary button fill | `#18191D` | `#ECEDEF` |
| `ink-2` | secondary text, icons | `#5F636C` | `#9B9FA8` |
| `device`, `device-soft` | this device (teal) | `#0E7A69`, `#E2F3EF` | `#3CCFB2`, `#0E2924` |
| `cloud`, `cloud-soft` | the cloud (indigo) | `#4C44E0`, `#EDECFD` | `#A3A2FF`, `#1E1D3B` |
| `success`, `success-soft` | Ready | `#137A3A`, `#E5F5EA` | `#57D68A`, `#10281A` |
| `warn`, `warn-soft` | Stopped | `#A35207`, `#FCF1E3` | `#F2B25C`, `#2E2312` |
| `danger` | errors | `#B42318` | `#F87171` |

Rules:
- Teal and indigo mean device and cloud and nothing else.
- The primary button is `bg-ink text-surface`.
- Focus rings are ink.
- No gradients, glows, washes or coloured shadows.
- Shadow: popovers and dialogs only, `0 12px 32px rgb(16 17 20 / .12), 0 1px 3px rgb(16 17 20 / .08)`.

## 2. Type

- **Geist** for the whole interface.
- **Literata** only inside the shared `Markdown` block, for lessons, answers and notes. That component stays exactly as it is.

| Utility | Size / line | Use |
|---|---|---|
| `text-h1` | 24/32, semibold, -0.02em | page title, one per page |
| `text-h2` | 18/26, semibold | a big sub-title (rare) |
| `text-h3` | 15/20, semibold | section headings ("Continue", "Units", "Recent questions") |
| `text-body` | 14/20 | interface text |
| `text-small` | 13/18 | secondary lines, buttons |
| `text-caption` | 12/16 | meta, status pills, counts |
| `text-reading` | 17/28, Literata | lesson text (inside `Markdown`) |

Writing rules:
- Sentence case. No ALL-CAPS labels and no eyebrow labels above headings.
- No "A · B · C" strings: use commas, or separate spans with a gap.
- No `font-serif` display titles.
- No monospace for labels: mono is for code, ids and keys only.

## 3. Shell

**Desktop (1100 px and wider):**
- The sidebar is 248 px wide on `paper`.
- The main panel sits beside it: `margin: 8px 8px 8px 0`, `border border-line`, `rounded-[12px]`, `bg-surface`, `overflow-hidden`.
- The page scrolls inside the panel.

**Sidebar:**
- The app mark plus "Learning OS" in 14 px semibold.
- Nav rows are 36 px: an 18 px lucide icon at stroke 1.75 plus a 14 px medium label. Inactive rows are `text-ink-2`; the active row is `bg-surface-2 text-ink`, with no bar and no colour.
- Order: Home, Courses (new page), Library, Study, Notes, Classroom, Lab.
- **No course list.**
- Footer: one line of device status (a 7 px dot plus a 12 px label), then "Tour" and "Settings" as small rows.

**Below 1100 px:**
- The sidebar is hidden.
- The top bar shows a menu button that opens the sidebar as a **drawer**: a left sheet, 248 px wide, full labels, a close button, a scrim behind.
- The panel loses its margin, border and radius.
- No icon-only rail, ever.

**Top bar** (inside the panel, 52 px, `border-b border-line`), left to right:
- The menu button, below 1100 px only.
- The breadcrumb, then the title (crumb in `ink-2`, a chevron, then the title). Both truncate with an ellipsis and never wrap.
- "Ask anything" (300 px at most, 32 px tall, `bg-surface-2`, with a search icon and the shortcut key Ctrl K or ⌘K). Hidden below 900 px and on Home.
- Jobs.
- The route control.
- Account.

**Jobs:** a 32 px outline button with a layers icon, "Jobs" and a count badge (indigo, white text). It opens a 380 px **popover** under the button, not a sheet:
- Header: "Jobs" and "2 running, 1 waiting".
- One row per job: title (13 px medium), detail (12 px: "QA Engineer, writing sections 8 of 17"), a 4 px indigo progress bar, then Pause and Stop as 28 px icon buttons.
- Waiting rows have no bar.
- Footer: "Finished today, 9" and "Keeps going while a tab is open".

**Route control:** a 32 px pill.
- On device: `bg-device-soft text-device`, laptop icon, "On device".
- Cloud: `bg-cloud-soft text-cloud`, cloud icon, "Cloud". While a call runs, a small spinner replaces the icon and the text stays "Cloud".
- Offline: `bg-surface-2 text-ink-2`, cloud-off icon, "Offline".
- Click opens a 340 px **popover**, "Where answers run":
  - a row for this device ("Gemma 4, ready. Works offline.", with a status);
  - a row for the cloud ("Gemini, for web search, long answers and other languages.");
  - a segmented control: Auto, Device only, Cloud only;
  - a footer: "Today 14 answers on this device, 6 in the cloud."
- No beam, no track.

**App mark (option A):**
- A 64 px viewBox, `rect rx=15 fill=#1C1D22`.
- Pages: `M14 21.5c5.5-2 11-1.6 16.5 1.6V45c-5.5-3-11-3.4-16.5-1.6Z` in white, and `M50 21.5c-5.5-2-11-1.6-16.5 1.6V45c5.5-3 11-3.4 16.5-1.6Z` in white at 72%.
- Bookmark: `M40 20.6V31l2.6-2.1 2.6 2.1V20.4Z` in `#3CCFB2`.
- In dark mode, add a 1 px white outline at 14%.
- Used for the sidebar (24 px), the favicon and the PWA icons.

## 4. Components

- **Buttons** (`rounded-[8px]`, 13 px medium):
  - primary: 32 px, `bg-ink text-surface`;
  - secondary: 32 px, `border border-line bg-surface`;
  - ghost: `text-ink-2`;
  - icon button: 32 × 32.
  - Small: 28 px, 12 px text.
- **Status pills:** 22 px tall, `px-2`, `rounded-[6px]`, 12 px medium, never wrapping.
  - Ready: `bg-success-soft text-success`.
  - Building N of M: `bg-cloud-soft text-cloud`.
  - Stopped N of M: `bg-warn-soft text-warn`.
  - Queued: `bg-surface-2 text-ink-2`.
  - Not built: `border border-line text-ink-2`.
- **Segmented control:** a `bg-surface-2` track with 2 px padding. The selected segment is `bg-surface` with a 1 px shadow; the others are `text-ink-2`. 28 px tall, with every label kept on one line.
- **Panel and rows:**
  - A group of items is one `rounded-[12px] border border-line` panel with `divide-y divide-line` rows, 52 to 56 px tall, padded `px-4 py-3`.
  - The row title is 14 px medium and the meta 12 px `ink-2`. Both truncate with an ellipsis.
  - On narrow widths, trailing status and actions wrap to a second line (`flex-wrap`, `ml-auto`). Columns must never overlap.
- **Section heading:** `text-h3` (15 px semibold), 10 px above its panel.
- **Inputs:** 32 or 40 px, `border border-line rounded-[8px]` (10 px for the big ask boxes), placeholder `ink-2`. The mic button sits beside send.
- **Popovers and dialogs:** `bg-surface border border-line rounded-[12px]` with the shadow from §1, and a 120 ms fade only.

**Responsive:**
- Two-column layouts are `flex flex-wrap`: main `flex-[999_1_480px] min-w-0`, side `flex-[1_1_260px] min-w-0`. The side column moves below; it never squeezes.
- Wide tables scroll inside their own box (`overflow-x-auto`).
- Toolbars wrap.
- Check every screen at 1440, 1280, 1100, 1024 and 900 px wide.

**Motion:**
- No entrance animations, staggers, spotlights or shimmer text.
- Allowed:
  - a spinner on running work;
  - progress bars;
  - streaming text;
  - a 120 ms fade on popovers and dialogs;
  - the route spinner;
  - the drawer sliding in (200 ms).

## 5. Screens

- **Home:**
  - "What do you want to learn?" (`text-h1`).
  - The ask box: a 2-line textarea, then attach, "Uses your library and the web", mic, send.
  - Starter buttons: "New course from a goal", "Add a link", "Quiz me on <unit>", "Today's plan".
  - Two columns:
    - main: "Continue" (unit title, "course, unit, concept N of M", progress bar, Ask the tutor and Continue), then "Courses" rows (progress ring, title, meta, status pill) with an "All courses" link;
    - side: "Building" (title, count, bar, step), then "Recent questions".
- **Courses** (new page, `/courses`):
  - "Courses" with "New course".
  - The learner's courses as rows: progress ring, title, meta, status, chevron.
  - Below them, "From the catalog": courses other learners built, with how many units are ready.
- **Course:**
  - Header: title, a meta row ("7 units", "2 ready", "Exam on 12 Dec", "Planned from your goal and 3 links"), then Listen and Ask the tutor.
  - "Roadmap": numbered nodes on a line, the label under each, scrolling sideways, with "61 of 74 topics picked. Edit topics".
  - "Units" rows: number, title and sub-line, status pill, a 110 px mastery bar with %, then an action (Continue, Open, Resume, Start, Build).
- **Learn:**
  - A tab row (Learn, Practice, Cards, Map) with, on the right, ‹ "Concept 4 of 13" ›, which opens the concept list in a drawer.
  - Depth: Simple, Standard, Deep. Listen.
  - The article is 680 px at most, centred: the title in `text-h1`-size semibold, the body in `Markdown`.
  - "Worked example" panel.
  - The footer has Save to notes, Ask about this, and "Next: <concept>".
- **Tutor:**
  - A toolbar with the mode segmented control (Answer, Guide me, Quiz me, Check my work), a scope button ("QA Engineer and the web") and New chat.
  - The thread is 720 px wide:
    - the user's message right-aligned on `surface-2`;
    - the agent's steps as a quiet timeline ("Searched QA Engineer, 6 passages"; "Read ISTQB Foundation syllabus, chapter 4");
    - the answer in `Markdown`;
    - source chips (number, site, title);
    - a footer (route chip "Cloud, 3.8 s", Copy, Draw this, Quiz me on this);
    - proposal cards (title, one line, Dismiss, Edit, the primary action).
  - The composer at the bottom has mic and send.
- **Library:**
  - Title with "12 sources, 214 passages, searchable offline"; Find sources and Add source.
  - An ask bar with a scope dropdown, mic and send.
  - Kind tabs (All, Web pages, Files, Notes, Searches) with counts.
  - Source rows: an icon tile, title and site or kind, then the meta (kind, passages, used in, added).
  - The side column has "Recent questions".
- **New course:**
  - One box for a goal, a syllabus, links and files, with "Plan the course".
  - "How it is built" panel rows:
    - Kind of course: Concepts, Coding, Maths and science, Languages, Hands-on skills.
    - Level: Beginner, Intermediate, Advanced.
    - Diagrams: Auto (at most 3 a unit, only where a picture helps) or Off.
    - Pictures from free sources: a switch, "Public domain and openly licensed images from Wikimedia Commons and Openverse, credited, kept for offline".
  - "Or start from the catalog": search, then cards in `repeat(auto-fill, minmax(240px, 1fr))` (title, kind, level, topics, a "N of M units ready" bar, Preview, "Use and pick topics").
  - Then the topic picker.
- **Notes, Lab, Settings, Snap, Classroom, sign-in, audio:** the same shell, tokens, panels and rows, and the same writing rules.
- **Welcome** (landing): keeps the #379 layout (big semibold headline, the ask box, Continue as guest and Sign in, route demo), in the new colours. The owner liked it.

## 6. Onboarding tour

It shows once after "Continue as guest", and "Tour" in the sidebar replays it.

Each step dims the page (`rgb(10 11 13 / .52)`), outlines the target with a 2 px white ring and a 16 px radius, and shows a 344 px card under it:
- the step number ("1 of 5");
- a 16 px semibold title;
- one or two 14 px sentences;
- dots, Skip and Next.

Escape closes it, focus moves into the card, and Back is there from step 2.

| Step | Points at | Title | Text |
|---|---|---|---|
| 1 | the ask box | Ask anything | A question, a link, a file or a goal. The agent works out what to do and shows each step. |
| 2 | Library | Your library | Everything you add lands here, searchable and cited. Ask across all of it. |
| 3 | Courses | Courses | Say what you want to learn and pick the topics. Units build while you study. |
| 4 | Study | Study | Today's plan, practice and cards, from what you have learned so far. |
| 5 | the route control | Where answers run | Teal is this device: free and offline. Indigo is the cloud. Click it for details. |

## 7. Who builds what

| Owner | Files |
|---|---|
| Coordinator (foundation PR, first) | `index.css`, `tokens.ts`, `components/ui/**`, `components/fx/**`, `shell/**` except `JobsTray.tsx`, `features/route/**`, `features/home/**`, `features/welcome/**`, the favicon and PWA icons |
| study-agent | `features/library/**`, `features/tutor/**`, `features/omnibar/**`, `features/study/AskSheet.tsx` |
| builder-ux | `shell/JobsTray.tsx` (the popover in §3), `features/course/CoursePage.tsx`, `features/study/**` except `AskSheet.tsx` |
| course-catalog | the new `features/courses/**` page and its nav entry, `features/course/NewCourse.tsx` with the topic picker, catalog browsing |
| fixes-voice-notes | `features/notes`, `lab`, `settings`, `snap`, `classroom`, `account`, `audio`, `capture`; the tour (new `components/tour/**`, plus a one-line hook in `shell/Shell.tsx` and the sidebar's Tour row once the foundation PR is in) |

Sessions can start on their screens at once with the existing token names. The values change when the foundation PR merges, so walk the screens again after it lands.
