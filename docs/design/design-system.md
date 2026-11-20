# Learning OS: Product Design Foundations and Design System

**Date:** 2026-11-20 · **Status:** v1.2, designed, with the owner's 22 decisions applied (see [review.md](review.md) › Decisions). Open: final palette confirmation, name and logo.
**Related:** [System design](../architecture/system-design.md) · [Feature map](../../design/feature-map.html) · [Screen specs](screen-specs.md) · [Design review](review.md)

**Living artifacts**
- Design system (tokens, 49 components with every state, usage rules): https://claude.ai/artifact/Lsu1u2puoCpJJJMejVhigG
- Screen designs (every screen by wave, desktop, tablet and phone, with a states board per screen): https://claude.ai/artifact/WcXubk2BJ88FahYNqNsaus

Both artifacts are private until shared from their Share menu. Where this document and the artifacts differ, the artifacts win for visuals and `screen-specs.md` wins for behaviour and copy.

---

## 1. Design principles

1. **A desk, not a chatbot.** The product is a workspace with tools. AI shows up inside tasks (a hint, a grade, a cleaned-up sentence), never as an empty chat box to figure out. Even Doubt opens from a passage, inside Learn.
2. **Always say where it ran.** Every AI result carries a RunBadge: On this device, Cloud, or Will run when online. This builds trust and makes the product's core advantage visible. Pack content written when the pack was built (pack hints, explanations) is not AI output at study time and carries no badge.
3. **Never blocked.** Reading, flashcards and multiple-choice practice work with no AI and no network. AI states are designed for failure first. Offline is shown as a normal state, never as an error.
4. **One system for a 12-year-old and a medical resident.** Density, explanation level and tone adapt through subject profiles; the layout and components stay the same. Every screen is shown with a school algebra chapter and a medical physiology topic.
5. **Hands free to think.** Pen and voice are first-class inputs wherever text is, and each has a typed alternative one press away.

## 2. Information architecture

### 2.1 OS shell

| Region | Desktop / tablet | Phone (< 600 px) |
|---|---|---|
| **Dock** | Left rail, 84 px: the apps for the current role, Settings at the bottom | Bottom bar: 4 apps + More (sheet with the rest and Settings) |
| **Status bar** | Top, 56 px: workspace switcher, command bar (Ctrl/Cmd+K), sync chip, model chip, queue chip (only when something waits), account | Top, 56 px: workspace switcher, an offline chip only when offline ("Offline" or "2 waiting"), search (opens the palette), account |
| **Stage** | Current app; content capped at 960 px (1200 for dashboards, 720 for the reader) | Current app, 16 px gutters |
| **Side panel** | 380 px: hints, notes, trace, learner drawer, doubt chat. Beside the stage on desktop; over the stage on tablet | Bottom sheet |
| **Focus layout** | No dock: onboarding, test taking, voice viva | Same |

### 2.2 Navigation by role

- **Learner:** Today · Library · Snap & Solve · Notes · Planner · Progress. A pack opens to tabs: Overview · Learn · Practice · Cards · Map · Listen. Phone bar: Today, Library, Snap, Progress, More.
- **Teacher:** Home · Library · Pack Builder · Batches · Assignments · Tests · Insights. Phone bar: Home, Library, Batches, Insights, More.
- **Owner and Admin:** one role per person, and an Owner or Admin can do everything a Teacher can. They see the teacher set, a divider, then the admin set: Members · Usage · Policy · Plan. Phone bar: Home, Insights, Usage, Members, More. There is no admin-only dock.
- **Hybrid Lab** is a demo and judging page, not a customer feature. It opens from Usage by the "How this was measured" link under Measured speed.
- **Personal workspace:** the learner set; Library also offers Add sources.

Roles add destinations; they never change where shared things live. Switching workspace changes the data, not the layout. The workspace switcher always shows the role next to the name.

### 2.3 Screen inventory (by build wave)

Full specs, routes and acceptance criteria: [screen-specs.md](screen-specs.md). Screens added during design are marked *added*.

| Wave | Screens |
|---|---|
| 1 | Sign-in (with email link and errors), keep your work (guest upgrade) *added*, guest start, join from an invite link or QR code *added*, workspace switcher, empty Today, command palette, device readiness, app shell and navigation by role |
| 2 | Add sources, build progress, pack review (concept, question, diagram editors), publish and versions, library (learner and teacher) |
| 3 | Today, onboarding (goal, starting point) *added*, pack home, Learn (reader), Practice (question, grade result), Cards, Snap & Solve, Progress, Planner *added*, Notes *added* |
| 4 | Teacher home *added*, batches, assignment, Insights heatmap, test builder, test taking, marks to confirm *added*, Usage & savings, Members *added*, Policy *added*, Plan *added* (key screen) |
| 5 | Ink canvas, dictation, voice commands, teach-back, concept map, source citations |
| 6–7 | Key screens: Listen player, Doubt chat, Research, Voice viva, Hybrid Lab, extension side panel. The phone boards are the phone web app (cloud and queued states, no on-device tutoring). Android is not designed now; when it is, it uses the Firebase AI Logic Android SDK |
| 7 | Live rooms *added*: join, lobby, question, reveal and final leaderboard for host (desktop) and participant (phone), with room-full, host-left, reconnecting and offline states |
| — | Palette decision *added*: the recommended Ink palette and the Graphite alternative on learner Today and teacher Insights, light and dark |

## 3. Design tokens

Direction: a calm study desk, built on colour theory rather than taste. One cool neutral ramp carries most of the screen. One ink-indigo primary ramp is reserved for action. Highlighter yellow survives only as the learner's own mark. Every colour is defined in **OKLCH**, so lightness steps are perceptually even and contrast is predictable from L. Tokens use the **shadcn/ui theme** names, plus product tokens (where AI ran, mark, mastery, status). The design system artifact is the source of truth (`tokens.json`, compiled to `tokens.css`); how the values were derived is in [review.md](review.md#colour-system).

### 3.1 Colour

**Distribution: 60 · 30 · 10.**
- About 60% neutral surfaces: `background`, `card`, `popover`.
- About 30% secondary surfaces and text: `muted`, `secondary`, `border`, `muted-foreground`.
- About 10% primary and emphasis: `primary`, `ring`, the current dock item, and status where it carries meaning.

The primary appears only on an action or the current location. It is never decoration.

**Ramps.**
- The neutral ramp has a small constant chroma, biased toward the primary hue (268).
- The primary ramp (hue 275) steps evenly in lightness from 0.97 to 0.26. Its chroma peaks at steps 500–600.

Values are `oklch(L C h)` with the sRGB hex beside them.

| Step | Neutral (hue 268) | Primary (hue 275) |
|---|---|---|
| 50 | `oklch(0.985 0.002 268)` #f9fafb | `oklch(0.97 0.014 275)` #f2f5ff |
| 100 | `oklch(0.968 0.004 268)` #f3f4f7 | `oklch(0.93 0.032 275)` #e1e7fe |
| 200 | `oklch(0.929 0.007 268)` #e5e7ec | `oklch(0.87 0.063 275)` #c8d2fe |
| 300 | `oklch(0.87 0.01 268)` #d1d4db | `oklch(0.79 0.105 275)` #a7b5fe |
| 400 | `oklch(0.64 0.016 268)` #888c96 | `oklch(0.7 0.155 275)` #8394fd |
| 500 | `oklch(0.554 0.018 268)` #6e737e | `oklch(0.61 0.185 275)` #6673f0 |
| 600 | `oklch(0.446 0.018 268)` #50545f | `oklch(0.53 0.2 275)` #5057dc |
| 700 | `oklch(0.372 0.017 268)` #3c404a | `oklch(0.46 0.18 275)` #4045ba |
| 800 | `oklch(0.279 0.015 268)` #252830 | `oklch(0.39 0.15 275)` #323693 |
| 900 | `oklch(0.21 0.013 268)` #16181e | `oklch(0.32 0.115 275)` #24296c |
| 950 | `oklch(0.165 0.011 268)` #0c0e13 | `oklch(0.26 0.085 275)` #191e4c |

**Theme tokens (shadcn names).**

| Token | Light | Dark | Use |
|---|---|---|---|
| `--background` | `oklch(0.985 0.002 268)` | `oklch(0.165 0.012 268)` | Page plane (60%) |
| `--card` | `oklch(1 0 0)` | `oklch(0.205 0.012 268)` | Cards, panels, inputs, status bar |
| `--popover` | `oklch(1 0 0)` | `oklch(0.245 0.012 268)` | Menus, dialogs, palette; lightest surface in dark |
| `--foreground` | `oklch(0.165 0.011 268)` | `oklch(0.965 0.004 268)` | Primary text |
| `--muted` | `oklch(0.968 0.004 268)` | `oklch(0.255 0.012 268)` | Insets, tracks, hover rows (30%) |
| `--muted-foreground` | `oklch(0.446 0.018 268)` | `oklch(0.73 0.014 268)` | Secondary text |
| `--secondary` | `oklch(0.968 0.004 268)` | `oklch(0.27 0.012 268)` | Secondary buttons, quiet chips |
| `--accent` | `oklch(0.968 0.004 268)` | `oklch(0.27 0.012 268)` | shadcn hover/highlight fill (not a brand accent) |
| `--primary` | `oklch(0.53 0.2 275)` | `oklch(0.74 0.12 275)` | Actions, links, current item (10%) |
| `--primary-foreground` | `oklch(1 0 0)` | `oklch(0.165 0.012 268)` | Text on primary |
| `--primary-soft` | `oklch(0.97 0.014 275)` | `oklch(0.3 0.06 275)` | Selected fills |
| `--border` | `oklch(0.929 0.007 268)` | `oklch(0.31 0.012 268)` | Hairlines, decorative only |
| `--input` | `oklch(0.64 0.016 268)` | `oklch(0.53 0.016 268)` | Control edges, 3:1 or more |
| `--ring` | `oklch(0.53 0.2 275)` | `oklch(0.74 0.12 275)` | Focus ring |
| `--destructive` | `oklch(0.42 0.14 27)` | `oklch(0.74 0.12 27)` | Errors, wrong, destructive |
| `--sidebar` | `oklch(1 0 0)` | `oklch(0.205 0.012 268)` | Dock (shadcn Sidebar) |
| `--sidebar-accent` | `oklch(0.97 0.014 275)` | `oklch(0.3 0.06 275)` | Current dock item |
| `--inverse` | `oklch(0.21 0.013 268)` | `oklch(0.93 0.006 268)` | Toasts, tooltips, explain bar |
| `--mark` | `oklch(0.925 0.158 100)` | `oklch(0.43 0.08 100)` | The learner's highlights only |
| `--selection` | `oklch(0.955 0.08 100)` | `oklch(0.36 0.06 100)` | Reader selection |

**Status and where-it-ran families.** There are four hue families, each with a text step and a soft fill.
- They are matched in lightness (text L 0.42–0.52 in light, 0.72–0.86 in dark) and in chroma (0.12 in light, 0.10 in dark), so no status shouts louder than another.
- The hues were chosen by a search for colour-blind separation. Under protanopia and deuteranopia simulation the worst pair is ΔE 10.6, against a target of 8.
- A colour never carries meaning alone: every status has an icon and a word.

| Family (hue) | Light text / fill | Dark text / fill | Tokens |
|---|---|---|---|
| Teal (180) | `oklch(0.52 0.094 180)` / `oklch(0.97 0.03 180)` | `oklch(0.86 0.1 180)` / `oklch(0.29 0.045 180)` | `success`, `run-device` (on this device) |
| Blue (250) | `oklch(0.46 0.12 250)` / `oklch(0.97 0.014 250)` | `oklch(0.72 0.1 250)` / `oklch(0.29 0.045 250)` | `info`, `run-cloud` (cloud) |
| Amber (85) | `oklch(0.52 0.106 85)` / `oklch(0.97 0.03 85)` | `oklch(0.82 0.1 85)` / `oklch(0.29 0.045 85)` | `warning`, `run-queued` (will run when online) |
| Red (27) | `oklch(0.42 0.14 27)` / `oklch(0.97 0.014 27)` | `oklch(0.74 0.12 27)` / `oklch(0.29 0.045 27)` | `destructive` |

**Data scales.** Charts and the mastery heatmap have their own scales, validated in both themes with the data-visualisation palette validator.
- **Categorical, `--chart-1` to `--chart-5`.** Blue, orange, aqua, yellow, magenta, in a fixed order that never cycles.
  - The worst colour-blind ΔE between neighbours is 9.7 in light and 9.0 in dark.
  - The normal-vision floor is 23.9 in light and 17.3 in dark.
  - `chart-4` sits below 3:1 on light surfaces, so every chart has direct labels and a table view.
- **Device and cloud series, `--chart-device` and `--chart-cloud`.** This is the one pair that sits side by side, in Usage. Their ΔE is about 20 in both themes.
- **Mastery, `--mastery-0` to `--mastery-4`.** A sequential scale on its own violet hue (305), kept apart from the action colour.
  - It runs light to dark in the light theme and dark to light in the dark theme.
  - Each step has an `-ink` text token.
  - Level names: 0 Not started, 1 Introduced, 2 Practising, 3 Secure, 4 Mastered.

**Dark theme, derived rather than inverted.**
- Chroma drops: primary from 0.20 to 0.12, status from 0.12 to 0.10.
- Surfaces get lighter as they rise: `background` L 0.165, `card` 0.205, `popover` 0.245.
- Shadows only mark edges.

Every pair in the table below was measured again in dark.

**High contrast.** This is an added light theme. Text is 7:1 or more on every surface, and control edges are near black.

**Measured contrast (WCAG 2.1 AA).** All 52 pairs pass in both themes.

| Pair | Use | Needs | Light | Dark |
|---|---|---|---|---|
| `foreground` on `background` | Body text on page | 4.5:1 | 18.46 ✓ | 17.41 ✓ |
| `foreground` on `card` | Body text on cards | 4.5:1 | 19.27 ✓ | 16.19 ✓ |
| `foreground` on `muted` | Text on insets | 4.5:1 | 17.57 ✓ | 14.25 ✓ |
| `muted-foreground` on `background` | Secondary text on page | 4.5:1 | 7.26 ✓ | 8.05 ✓ |
| `muted-foreground` on `card` | Secondary text on cards | 4.5:1 | 7.58 ✓ | 7.49 ✓ |
| `muted-foreground` on `muted` | Secondary text on insets | 4.5:1 | 6.91 ✓ | 6.59 ✓ |
| `primary` on `background` | Links on page | 4.5:1 | 5.40 ✓ | 8.20 ✓ |
| `primary` on `card` | Links on cards | 4.5:1 | 5.64 ✓ | 7.62 ✓ |
| `primary-foreground` on `primary` | Primary button label | 4.5:1 | 5.64 ✓ | 8.20 ✓ |
| `primary-soft-foreground` on `primary-soft` | Selected item text | 4.5:1 | 6.94 ✓ | 8.64 ✓ |
| `sidebar-accent-foreground` on `sidebar-accent` | Current dock item | 4.5:1 | 6.94 ✓ | 8.64 ✓ |
| `sidebar-foreground` on `sidebar` | Dock labels | 4.5:1 | 7.58 ✓ | 7.49 ✓ |
| `secondary-foreground` on `secondary` | Secondary button label | 4.5:1 | 16.16 ✓ | 13.62 ✓ |
| `destructive` on `card` | Error text on cards | 4.5:1 | 9.08 ✓ | 7.40 ✓ |
| `destructive-foreground` on `destructive` | Danger button label | 4.5:1 | 9.08 ✓ | 7.95 ✓ |
| `inverse-foreground` on `inverse` | Toast and tooltip text | 4.5:1 | 16.98 ✓ | 14.73 ✓ |
| `inverse-accent` on `inverse` | Action in a toast | 4.5:1 | 11.88 ✓ | 6.13 ✓ |
| `foreground` on `mark` | Text on a highlight | 4.5:1 | 15.57 ✓ | 7.29 ✓ |
| `foreground` on `selection` | Text on selection | 4.5:1 | 17.01 ✓ | 9.77 ✓ |
| `success` on `card` | Success text | 4.5:1 | 5.24 ✓ | 12.19 ✓ |
| `success` on `success-soft` | Success on its fill | 4.5:1 | 4.86 ✓ | 9.42 ✓ |
| `warning` on `card` | Warning text | 4.5:1 | 5.56 ✓ | 10.22 ✓ |
| `warning` on `warning-soft` | Warning on its fill | 4.5:1 | 5.10 ✓ | 8.07 ✓ |
| `destructive` on `destructive-soft` | Error on its fill | 4.5:1 | 8.29 ✓ | 5.93 ✓ |
| `info` on `info-soft` | Info on its fill | 4.5:1 | 6.54 ✓ | 5.71 ✓ |
| `foreground` on `info-soft` | Banner text on info fill | 4.5:1 | 17.69 ✓ | 12.72 ✓ |
| `run-device` on `run-device-bg` | On this device badge | 4.5:1 | 4.86 ✓ | 9.42 ✓ |
| `run-cloud` on `run-cloud-bg` | Cloud badge | 4.5:1 | 6.54 ✓ | 5.71 ✓ |
| `run-queued` on `run-queued-bg` | Queued badge | 4.5:1 | 5.10 ✓ | 8.07 ✓ |
| `mastery-0-ink` on `mastery-0` | Mastery 0 number | 4.5:1 | 17.57 ✓ | 14.25 ✓ |
| `mastery-1-ink` on `mastery-1` | Mastery 1 number | 4.5:1 | 13.20 ✓ | 10.09 ✓ |
| `mastery-2-ink` on `mastery-2` | Mastery 2 number | 4.5:1 | 8.65 ✓ | 5.69 ✓ |
| `mastery-3-ink` on `mastery-3` | Mastery 3 number | 4.5:1 | 4.98 ✓ | 5.91 ✓ |
| `mastery-4-ink` on `mastery-4` | Mastery 4 number | 4.5:1 | 8.37 ✓ | 10.73 ✓ |
| `input` on `card` | Input border on cards | 3:1 | 3.37 ✓ | 3.39 ✓ |
| `input` on `background` | Input border on page | 3:1 | 3.22 ✓ | 3.65 ✓ |
| `ring` on `card` | Focus ring on cards | 3:1 | 5.64 ✓ | 7.62 ✓ |
| `ring` on `background` | Focus ring on page | 3:1 | 5.40 ✓ | 8.20 ✓ |
| `mastery-3` on `card` | Mastery 3 cell edge | 3:1 | 4.98 ✓ | 5.50 ✓ |
| `mastery-4` on `card` | Mastery 4 cell edge | 3:1 | 8.37 ✓ | 9.98 ✓ |
| `chart-1` on `card` | Chart 1 mark | 3:1 | 4.90 ✓ | 4.90 ✓ |
| `chart-2` on `card` | Chart 2 mark | 3:1 | 3.32 ✓ | 4.64 ✓ |
| `chart-3` on `card` | Chart 3 mark | 3:1 | 3.42 ✓ | 5.22 ✓ |
| `chart-5` on `card` | Chart 5 mark | 3:1 | 3.95 ✓ | 4.23 ✓ |
| `chart-device` on `card` | Device bar | 3:1 | 3.44 ✓ | 12.19 ✓ |
| `chart-cloud` on `card` | Cloud bar | 3:1 | 6.62 ✓ | 7.26 ✓ |
| `success-foreground` on `success` | Text on success fill | 4.5:1 | 5.24 ✓ | 13.11 ✓ |
| `inverse-accent` on `inverse-hover` | Toast action on hover | 4.5:1 | 9.82 ✓ | 4.92 ✓ |
| `info` on `card` | Info text | 4.5:1 | 7.12 ✓ | 7.27 ✓ |
| `run-device` on `card` | Device text on cards | 4.5:1 | 5.24 ✓ | 12.19 ✓ |
| `run-cloud` on `card` | Cloud text on cards | 4.5:1 | 7.12 ✓ | 7.27 ✓ |
| `run-queued` on `card` | Queued text on cards | 4.5:1 | 5.56 ✓ | 10.22 ✓ |

### 3.2 Typography

One modular scale, ratio 1.2 from a 14 px base: **12 · 14 · 17 · 20 · 24 · 29 · 35**. Three weights only: **400, 500, 600**.

| Role | Family | Weights | Use |
|---|---|---|---|
| Display | Sora | 600 | Page titles, numbers |
| UI | Inter | 400, 500, 600 | Controls, labels, tables |
| Reading | Source Serif 4 | 400, 600 | Explanations, question stems (the reader can switch to Inter) |
| Mono | JetBrains Mono | 400, 500 | Traces, pack codes, keys, heatmap numbers |

| Style | Size / line height | Use |
|---|---|---|
| `t-display` | 35/42 | Display |
| `t-stat` | 29/36 | Big numbers |
| `t-title-l` | 24/32 | Page h1 |
| `t-title-m` | 20/28 | |
| `t-title-s` | 17/24 | Section h2 |
| `t-body-l` | 17/26 | |
| `t-body` | 14/21 | |
| `t-body-strong` | 14/21 | |
| `t-label` | 14/20 | |
| `t-caption` | 12/16 | |
| `t-overline` | 12/16 | Uppercase |
| `t-reader` | 17/28 | Reading text, 68 characters max |
| `t-reader-h` | 24/32 | |
| `t-reader-s` | 14/22 | |
| `t-mono` | 14/20 | |
| `t-mono-s` | 12/16 | |

Formulas render with KaTeX at 1.05em. Tables, meters and timers use tabular numerals.

### 3.3 Spacing, radius, elevation, motion

| Category | Values |
|---|---|
| Spacing (4/8 grid) | `space-4` · `8` · `12` · `16` · `20` · `24` · `32` · `40` · `48` · `64`. Use 4 inside chips, 8 between related controls, 12 inside cards, 16 between cards, 24 between sections |
| Radius | shadcn `--radius` is 0.75rem (12 px). `radius-sm` 4 (checkboxes, tags, keys) · `radius-md` 8 (buttons, inputs) · `radius-lg` 12 (cards, dialogs) · `radius-pill` |
| Elevation | Flat by default; cards are a hairline. `shadow-2` for popovers, menus and toasts · `shadow-3` for dialogs, sheets and the palette. In dark, lighter surfaces show height |
| Decoration | None: no gradients, glows or ornamental illustration. The ruled lines on the ink canvas stay, because they help handwriting |
| Motion | `duration-fast` 120 ms · `duration-panel` 200 ms · `duration-page` 320 ms · `ease-out`. All motion is removed under `prefers-reduced-motion` |
| Sizes | `size-dock` 84 · `size-statusbar` 56 · `size-panel` 380 |
| Breakpoints | Shell: phone < 600 · tablet 600–1024 · desktop > 1024. Components: container queries on the stage (`container: stage / inline-size`) at 880 px and 560 px of stage width |
| Targets | 44 × 44 px under `pointer: coarse` (small visuals get a pseudo-element hit area); 24 px minimum for pointers; safe-area insets on fixed edges |

**Focus ring.** 2 px solid `ring` at full opacity with a 2 px offset (`outline-2 outline-offset-2 outline-ring`). shadcn components ship `focus-visible:ring-ring/50` with a 3 px ring: replace `ring-ring/50` with `ring-ring` and use `ring-2 ring-offset-2 ring-offset-background` when installing them, so the ring holds 3:1 on every surface.

**Stylesheet.** The app's styles are this theme plus shadcn components and Tailwind utilities. The design system artifact's `components/bundle.css` is a reference for how each state looks, not a stylesheet to ship.

### 3.4 Icons

Use [lucide](https://lucide.dev) throughout (`lucide-react`), at 20 px with a 1.75 stroke, plus 16 px and 24 px variants. No filled icons, emoji or AI sparkles. The Google sign-in mark comes from Google's branding guidelines, not lucide.

### 3.5 shadcn/ui theme (paste into `apps/web/src/index.css`)

This block is generated from the tokens above, for Tailwind v4 with shadcn CSS-variable theming. The app sets the `dark` class from the user's theme setting, and follows the system theme by default.

```css
/* apps/web/src/index.css — Learning OS theme for shadcn/ui (Tailwind v4). Generated from docs/design tokens; edit the tokens, not this block. */
@import "tailwindcss";
@import "tw-animate-css";

@custom-variant dark (&:is(.dark *));

:root {
  --radius: 0.75rem;
  --background: oklch(0.985 0.002 268);
  --foreground: oklch(0.165 0.011 268);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.165 0.011 268);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.165 0.011 268);
  --primary: oklch(0.53 0.2 275);
  --primary-foreground: oklch(1 0 0);
  --secondary: oklch(0.968 0.004 268);
  --secondary-foreground: oklch(0.21 0.013 268);
  --muted: oklch(0.968 0.004 268);
  --muted-foreground: oklch(0.446 0.018 268);
  --accent: oklch(0.968 0.004 268);
  --accent-foreground: oklch(0.21 0.013 268);
  --destructive: oklch(0.42 0.14 27);
  --border: oklch(0.929 0.007 268);
  --input: oklch(0.64 0.016 268);
  --ring: oklch(0.53 0.2 275);
  --chart-1: oklch(0.55 0.16 255);
  --chart-2: oklch(0.66 0.17 45);
  --chart-3: oklch(0.62 0.13 165);
  --chart-4: oklch(0.76 0.156 80);
  --chart-5: oklch(0.62 0.16 330);
  --sidebar: oklch(1 0 0);
  --sidebar-foreground: oklch(0.446 0.018 268);
  --sidebar-primary: oklch(0.53 0.2 275);
  --sidebar-primary-foreground: oklch(1 0 0);
  --sidebar-accent: oklch(0.97 0.014 275);
  --sidebar-accent-foreground: oklch(0.46 0.18 275);
  --sidebar-border: oklch(0.929 0.007 268);
  --sidebar-ring: oklch(0.53 0.2 275);
  /* Product tokens */
  --destructive-foreground: oklch(1 0 0);
  --muted-strong: oklch(0.929 0.007 268);
  --disabled-foreground: oklch(0.64 0.016 268);
  --primary-soft: oklch(0.97 0.014 275);
  --primary-soft-foreground: oklch(0.46 0.18 275);
  --primary-hover: oklch(0.46 0.18 275);
  --inverse: oklch(0.21 0.013 268);
  --inverse-foreground: oklch(0.985 0.002 268);
  --inverse-accent: oklch(0.87 0.063 275);
  --mark: oklch(0.925 0.158 100);
  --selection: oklch(0.955 0.08 100);
  --success: oklch(0.52 0.094 180);
  --success-soft: oklch(0.97 0.03 180);
  --warning: oklch(0.52 0.106 85);
  --warning-soft: oklch(0.97 0.03 85);
  --destructive-soft: oklch(0.97 0.014 27);
  --success-foreground: oklch(1 0 0);
  --inverse-hover: oklch(0.279 0.015 268);
  --chart-device: oklch(0.62 0.112 180);
  --chart-cloud: oklch(0.48 0.15 255);
  --info: oklch(0.46 0.12 250);
  --info-soft: oklch(0.97 0.014 250);
  --run-device: oklch(0.52 0.094 180);
  --run-device-bg: oklch(0.97 0.03 180);
  --run-cloud: oklch(0.46 0.12 250);
  --run-cloud-bg: oklch(0.97 0.014 250);
  --run-queued: oklch(0.52 0.106 85);
  --run-queued-bg: oklch(0.97 0.03 85);
  --mastery-0: oklch(0.968 0.004 268);
  --mastery-1: oklch(0.88 0.06 305);
  --mastery-2: oklch(0.76 0.11 305);
  --mastery-3: oklch(0.56 0.15 305);
  --mastery-4: oklch(0.44 0.15 305);
  --mastery-0-ink: oklch(0.165 0.011 268);
  --mastery-1-ink: oklch(0.165 0.011 268);
  --mastery-2-ink: oklch(0.165 0.011 268);
  --mastery-3-ink: oklch(1 0 0);
  --mastery-4-ink: oklch(1 0 0);
  --paper: oklch(1 0 0);
  --paper-rule: oklch(0.929 0.007 268);
  --pen: oklch(0.165 0.011 268);
  --scrim: oklch(0.21 0.013 268 / 0.45);
}

/* High contrast: an added light theme, chosen in Settings › Reader › Theme. The app sets class="contrast" on <html> (never together with .dark). */
.contrast {
  --background: oklch(1 0 0);
  --foreground: oklch(0 0 0);
  --card-foreground: oklch(0 0 0);
  --popover-foreground: oklch(0 0 0);
  --primary: oklch(0.39 0.15 275);
  --muted-foreground: oklch(0.279 0.015 268);
  --destructive: oklch(0.36 0.12 27);
  --border: oklch(0.554 0.018 268);
  --input: oklch(0.21 0.013 268);
  --ring: oklch(0 0 0);
  --sidebar-foreground: oklch(0.279 0.015 268);
  --sidebar-accent-foreground: oklch(0.32 0.115 275);
  --primary-soft-foreground: oklch(0.32 0.115 275);
  --success: oklch(0.4 0.1 180);
  --warning: oklch(0.4 0.09 85);
  --info: oklch(0.38 0.11 250);
  --run-device: oklch(0.4 0.1 180);
  --run-cloud: oklch(0.38 0.11 250);
  --run-queued: oklch(0.4 0.09 85);
}

.dark {
  --background: oklch(0.165 0.012 268);
  --foreground: oklch(0.965 0.004 268);
  --card: oklch(0.205 0.012 268);
  --card-foreground: oklch(0.965 0.004 268);
  --popover: oklch(0.245 0.012 268);
  --popover-foreground: oklch(0.965 0.004 268);
  --primary: oklch(0.74 0.12 275);
  --primary-foreground: oklch(0.165 0.012 268);
  --secondary: oklch(0.27 0.012 268);
  --secondary-foreground: oklch(0.965 0.004 268);
  --muted: oklch(0.255 0.012 268);
  --muted-foreground: oklch(0.73 0.014 268);
  --accent: oklch(0.27 0.012 268);
  --accent-foreground: oklch(0.965 0.004 268);
  --destructive: oklch(0.74 0.12 27);
  --border: oklch(0.31 0.012 268);
  --input: oklch(0.53 0.016 268);
  --ring: oklch(0.74 0.12 275);
  --chart-1: oklch(0.62 0.14 255);
  --chart-2: oklch(0.62 0.15 45);
  --chart-3: oklch(0.62 0.12 165);
  --chart-4: oklch(0.66 0.13 80);
  --chart-5: oklch(0.6 0.14 330);
  --sidebar: oklch(0.205 0.012 268);
  --sidebar-foreground: oklch(0.73 0.014 268);
  --sidebar-primary: oklch(0.74 0.12 275);
  --sidebar-primary-foreground: oklch(0.165 0.012 268);
  --sidebar-accent: oklch(0.3 0.06 275);
  --sidebar-accent-foreground: oklch(0.85 0.074 275);
  --sidebar-border: oklch(0.31 0.012 268);
  --sidebar-ring: oklch(0.74 0.12 275);
  /* Product tokens */
  --destructive-foreground: oklch(0.165 0.012 268);
  --muted-strong: oklch(0.31 0.012 268);
  --disabled-foreground: oklch(0.5 0.012 268);
  --primary-soft: oklch(0.3 0.06 275);
  --primary-soft-foreground: oklch(0.85 0.074 275);
  --primary-hover: oklch(0.8 0.1 275);
  --inverse: oklch(0.93 0.006 268);
  --inverse-foreground: oklch(0.2 0.012 268);
  --inverse-accent: oklch(0.46 0.17 275);
  --mark: oklch(0.43 0.08 100);
  --selection: oklch(0.36 0.06 100);
  --success: oklch(0.86 0.1 180);
  --success-soft: oklch(0.29 0.045 180);
  --warning: oklch(0.82 0.1 85);
  --warning-soft: oklch(0.29 0.045 85);
  --destructive-soft: oklch(0.29 0.045 27);
  --success-foreground: oklch(0.165 0.012 268);
  --inverse-hover: oklch(0.86 0.006 268);
  --chart-device: oklch(0.86 0.1 180);
  --chart-cloud: oklch(0.72 0.12 250);
  --info: oklch(0.72 0.1 250);
  --info-soft: oklch(0.29 0.045 250);
  --run-device: oklch(0.86 0.1 180);
  --run-device-bg: oklch(0.29 0.045 180);
  --run-cloud: oklch(0.72 0.1 250);
  --run-cloud-bg: oklch(0.29 0.045 250);
  --run-queued: oklch(0.82 0.1 85);
  --run-queued-bg: oklch(0.29 0.045 85);
  --mastery-0: oklch(0.255 0.012 268);
  --mastery-1: oklch(0.36 0.07 305);
  --mastery-2: oklch(0.5 0.11 305);
  --mastery-3: oklch(0.66 0.12 305);
  --mastery-4: oklch(0.82 0.09 305);
  --mastery-0-ink: oklch(0.965 0.004 268);
  --mastery-1-ink: oklch(0.965 0.004 268);
  --mastery-2-ink: oklch(0.965 0.004 268);
  --mastery-3-ink: oklch(0.165 0.012 268);
  --mastery-4-ink: oklch(0.165 0.012 268);
  --paper: oklch(0.205 0.012 268);
  --paper-rule: oklch(0.31 0.012 268);
  --pen: oklch(0.965 0.004 268);
  --scrim: oklch(0 0 0 / 0.6);
}

@theme inline {
  --radius-sm: calc(var(--radius) - 8px);
  --radius-md: calc(var(--radius) - 4px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
  --font-sans: "Inter", ui-sans-serif, system-ui, sans-serif;
  --font-display: "Sora", ui-sans-serif, system-ui, sans-serif;
  --font-serif: "Source Serif 4", Georgia, serif;
  --font-mono: "JetBrains Mono", ui-monospace, monospace;
  /* Type scale (1.2 from 14) as Tailwind text utilities */
  --text-caption: 12px; --text-caption--line-height: 16px;
  --text-body: 14px; --text-body--line-height: 21px;
  --text-body-l: 17px; --text-body-l--line-height: 26px;
  --text-title-s: 17px; --text-title-s--line-height: 24px;
  --text-title-m: 20px; --text-title-m--line-height: 28px;
  --text-title-l: 24px; --text-title-l--line-height: 32px;
  --text-stat: 29px; --text-stat--line-height: 36px;
  --text-display: 35px; --text-display--line-height: 42px;
  --text-reader: 17px; --text-reader--line-height: 28px;
  /* Elevation and motion */
  --shadow-popover: 0 8px 24px oklch(0.21 0.013 268 / 0.12);
  --shadow-dialog: 0 24px 64px oklch(0.21 0.013 268 / 0.18);
  --ease-out: cubic-bezier(0.2, 0, 0, 1);
  --animate-duration-fast: 120ms; --animate-duration-panel: 200ms; --animate-duration-page: 320ms;
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-chart-1: var(--chart-1);
  --color-chart-2: var(--chart-2);
  --color-chart-3: var(--chart-3);
  --color-chart-4: var(--chart-4);
  --color-chart-5: var(--chart-5);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-muted-strong: var(--muted-strong);
  --color-disabled-foreground: var(--disabled-foreground);
  --color-primary-soft: var(--primary-soft);
  --color-primary-soft-foreground: var(--primary-soft-foreground);
  --color-primary-hover: var(--primary-hover);
  --color-inverse: var(--inverse);
  --color-inverse-foreground: var(--inverse-foreground);
  --color-inverse-accent: var(--inverse-accent);
  --color-mark: var(--mark);
  --color-selection: var(--selection);
  --color-success: var(--success);
  --color-success-soft: var(--success-soft);
  --color-warning: var(--warning);
  --color-warning-soft: var(--warning-soft);
  --color-destructive-soft: var(--destructive-soft);
  --color-success-foreground: var(--success-foreground);
  --color-inverse-hover: var(--inverse-hover);
  --color-chart-device: var(--chart-device);
  --color-chart-cloud: var(--chart-cloud);
  --color-info: var(--info);
  --color-info-soft: var(--info-soft);
  --color-run-device: var(--run-device);
  --color-run-device-bg: var(--run-device-bg);
  --color-run-cloud: var(--run-cloud);
  --color-run-cloud-bg: var(--run-cloud-bg);
  --color-run-queued: var(--run-queued);
  --color-run-queued-bg: var(--run-queued-bg);
  --color-mastery-0: var(--mastery-0);
  --color-mastery-1: var(--mastery-1);
  --color-mastery-2: var(--mastery-2);
  --color-mastery-3: var(--mastery-3);
  --color-mastery-4: var(--mastery-4);
  --color-mastery-0-ink: var(--mastery-0-ink);
  --color-mastery-1-ink: var(--mastery-1-ink);
  --color-mastery-2-ink: var(--mastery-2-ink);
  --color-mastery-3-ink: var(--mastery-3-ink);
  --color-mastery-4-ink: var(--mastery-4-ink);
  --color-paper: var(--paper);
  --color-paper-rule: var(--paper-rule);
  --color-pen: var(--pen);
}

@layer base {
  * { @apply border-border outline-ring; }
  body { @apply bg-background text-foreground; }
}
```

## 4. Components

### 4.1 Core set and their shadcn/ui bases

There are 49 components, plus RunHint and the live-room pieces. Each has a card in the design system artifact that lists:
- what you provide
- every state, with its copy
- keyboard and screen-reader behaviour
- do's and don'ts

The artifact previews are drawn in plain HTML and CSS so the owner can review them. The app builds each component on the shadcn/ui component named below. Install them in `apps/web` with `pnpm dlx shadcn@latest add <names>`; each screen spec lists its own names. "Hand-built" means there is no shadcn base, so the component is built in `packages/ui` from the listed primitives.

**Overlays.** Use shadcn's Radix-based Dialog, AlertDialog, Sheet, Drawer, Popover and DropdownMenu rather than native `<dialog>` or the `popover` attribute. They meet the same requirements:
- focus moves in and stays contained
- Escape closes
- focus returns to the trigger
- the background is inert
- there is a visible Close control
- AlertDialog autofocuses the safe action

| Design-system component | shadcn/ui base (install name) | Customised |
|---|---|---|
| Button | `button` | Variants `default` (primary), `secondary`, `ghost`, `destructive`, `outline`; sizes `sm` (32), `default` (36), `lg` (44), `icon`; loading uses `spinner` |
| IconButton | `button` (size `icon`) + `tooltip` | Tooltip repeats the aria-label; `aria-pressed` for toggles |
| Link | `button` (variant `link`) or plain `<a>` | Underline always on in body text |
| TextField | `field`, `input`, `label` + Zod via `form` (react-hook-form) | Hint and error wired with `aria-describedby` |
| TextArea | `textarea`, `field` | Counter at 80% of maxLength |
| Select | `select` | Native `<select>` on phones |
| Checkbox | `checkbox`, `field` | Description line |
| Radio | `radio-group`, `field` | Card-style options in Publish |
| Switch | `switch`, `field` | Saves immediately, reverts on error with a toast |
| UploadDropzone | Hand-built on `card` + `input` (type file) + `item` (file rows) + `progress` | Drag state, per-file status |
| DictationField | Hand-built on `input-group` + `textarea` + `button` + `badge` | Raw/clean states, command chips, level meter |
| InkCanvas | Hand-built (`perfect-freehand`) + `toggle-group` toolbar + `button` | Pressure, palm rejection, lasso, typed alternative |
| Tabs | `tabs` for in-page views; route tabs are links styled like `tabs` | `aria-current="page"` on route tabs |
| Segmented control | `toggle-group` (type `single`) | |
| Breadcrumb | `breadcrumb` | |
| Dock | `sidebar` (collapsible `icon`) on desktop and tablet; hand-built bottom bar on phone | Icon over label, role sets |
| StatusBar | Hand-built header with `button`, `badge`, `dropdown-menu`, `popover`, `kbd` | Sync, model and queue chips |
| WorkspaceSwitcher | `dropdown-menu` (sidebar team-switcher pattern); `drawer` on phone | Role under the name |
| CommandPalette | `command` (`CommandDialog`) | Voice input, RunHint on rows, confirm row |
| Card | `card` | |
| Panel | Hand-built `<aside>` with `scroll-area` on desktop; `sheet` (side `right`) on tablet | 380 px |
| Dialog | `dialog`; `alert-dialog` for destructive confirms | Autofocus on the safe action |
| Sheet | `drawer` (bottom) on phone | Visible Close button |
| Popover | `popover`; menus are `dropdown-menu` | |
| Tooltip | `tooltip` | Opens on focus at once |
| Toast | `sonner` | One at a time; actions stay until dismissed |
| Banner | `alert` | Tones by our extra tokens |
| Progress | `progress` (bar); ring hand-built SVG | Tones: primary, device, queued |
| Skeleton | `skeleton` | No shimmer under reduced motion |
| EmptyState | `empty` | |
| StepProgress | Hand-built on `item` + `spinner` | Named steps, per-step status |
| Table | `table` (+ TanStack data-table pattern for sorting) | Stacked layout in narrow containers |
| List | `item` | |
| Heatmap | Hand-built on `table` primitives (role `grid`) + `tooltip` | Mastery scale, roving focus |
| MasteryMeter | Hand-built | Five-step mastery scale, level name |
| Stat | `card` | |
| Chart (Usage, Lab, live room reveal) | `chart` (Recharts) | Chart scale `--chart-1…5`, device/cloud colours, table view |
| ConceptChip | `badge` (variant `outline`, `asChild` button) | Level dot |
| QuestionCard | `card` + `radio-group` + `field` + `textarea` + `toggle-group` (answer mode) | Option states |
| HintLadder | Hand-built on `card` + `button` | Locked rungs, end-of-ladder row |
| FlashCard | Hand-built on `card` + `button` | Flip, ratings with intervals |
| RubricResult | `card` + `item` + `alert` | Criteria rows, caution row |
| ReaderBlock | Hand-built typography; explain bar on `toggle-group` in a `popover` | Selection toolbar, citations |
| DiagramFrame | `card` + hand-built zoom | Alt-text view |
| AudioPlayer | Hand-built on `slider` + `button` | Transcript sync |
| RunBadge | `badge` (custom variants `device`, `cloud`, `queued`) as a button + `tooltip` | Opens TraceDrawer |
| RunHint | Hand-built (icon + text) | Before-action label |
| StreamText | Hand-built + `button` + `spinner` | Preparing, streaming, stopped, failed |
| TraceDrawer | `sheet` (right) on desktop and tablet, `drawer` on phone | Learner and admin views |
| ModelStatus | `card` + `progress` + `badge` | States from the Kernel |
| QueueIndicator | `badge` + `popover` (`drawer` on phone) + `item` | Cancel per task |
| Avatar (members, presence) | `avatar` | Initials |
| Date inputs (exam date, due date, test window) | `popover` + `calendar` | |
| Concept map | Hand-built SVG + list view | Keyboard nodes |
| Live room presence and leaderboard | `avatar`, `item`, `table`, `progress` | Realtime updates |
| Icons | `lucide-react` | 20 px default, 1.75 stroke |

Every component defines default, hover, focus-visible, active, disabled, loading and error states, or says why one doesn't apply. Each also defines its keyboard behaviour and its ARIA role.

### 4.2 RunBadge

**Problem:** users and judges need to see where each AI result ran without reading a log.

| Property | Type | Default | Description |
|---|---|---|---|
| `target` | `device \| cloud \| queued \| none` | required | Where it ran |
| `reason` | string | none | In the accessible name and tooltip: "offline", "needs web search", "too long for this device" |
| `fellBack` | boolean | false | Label becomes "Switched to cloud" |
| `size` | `sm` (24 px) \| `md` (28 px) | `sm` | |

| State | Behaviour |
|---|---|
| device | Green chip, chip icon, "On this device" |
| cloud | Blue chip, cloud icon, "Cloud" |
| queued | Amber chip, clock icon, "Will run when online" |
| switched | Cloud colours, "Switched to cloud"; tooltip "This one was too long for your device, so the cloud handled it." |
| Activated (click/Enter) | Opens TraceDrawer: learners see where, why and timings; admins also see model, mode, estimated tokens and estimated cost |

**Before running:** RunBadge is only ever on a result (finished or queued). A control that will use the cloud carries a **RunHint** beside it instead: a cloud glyph and "Uses the cloud" in `text-muted` (class `runhint`).

**Accessibility:** a button whose name includes target and reason; appears inside the result's live region so it's announced once with the result; icon shape differs per target, so never colour alone; under `pointer: coarse` a pseudo-element gives it a 44 px hit area.

### 4.3 StreamText

**Problem:** on-device and cloud responses arrive token by token and can be interrupted. On-device output starts after about 3 seconds on a CPU and writes about 40 characters a second, so the waiting state matters.

| State | Behaviour |
|---|---|
| Preparing | Text label within 0.4 s: "Thinking on this device…" or "Asking the cloud…" (pulsing dots, no bare spinner). The first word targets 3 s or less on a capable device when warm |
| Streaming | Text appends with a caret; Stop button (Escape also stops); reserved min-height so nothing jumps |
| Done | RunBadge appears; actions (Simpler, Another example, Copy or Save) fade in |
| Interrupted | Partial text kept, muted, "Stopped" and Retry |
| Failed | Inline message with one next step: Try again, Run when online, or Use the cloud |
| Queued | Queued card in place of the text: "You're offline. This will run when you're back online." |
| Language not on device | Cloud badge with the reason: on-device answers are in English at launch; other languages use the cloud |

**Accessibility:** container is `aria-live="polite"` with `aria-busy` while streaming; announces once on completion, not per token.

### 4.4 InkCanvas

| Property | Type | Default | Description |
|---|---|---|---|
| `tools` | pen, highlighter, eraser, lasso | all | Keys P, H, E, L |
| `background` | ruled, grid, blank, image | ruled | Image for diagram labelling |
| `onSubmit` | `(png, strokes) => void` | required | PNG for the model, strokes for replay |
| `palmRejection` | boolean | true | Ignore touch while a pen is in range |

Behaviour: pressure-sensitive strokes, undo/redo, two-finger pan and zoom, autosave of strokes. After "Check my working" the device reads the page and shows the lines it read ("Is this what you wrote?") for the learner to correct before grading; grading then marks each step and names the first wrong step on the page. Hard-to-read lines offer "Send to the cloud" or "Type it instead". **Accessibility:** "Type instead" sits in the toolbar for every ink question; tools are keyboard reachable; the canvas has a text description of its purpose and stroke count.

### 4.5 DictationField

Any TextField or TextArea gains a mic button and a push-to-talk key (hold Ctrl+Space). Speech is transcribed in the cloud through Firebase AI Logic, then the device tidies the words using the open pack's vocabulary, so dictation needs a connection. States: idle → listening (level meter, no live words) → transcribing ("Turning your speech into text…") → cleaning up (raw text shown faintly with fillers struck through, then replaced) → done (Cloud and On this device badges; Undo restores the raw transcript). Offline, the field says dictation needs a connection and offers to record now and transcribe later (queued badge). The browser's own speech input is an optional switch, off unless organisers approve it. Spoken commands appear as chips with Apply and Cancel and never apply by themselves. **Accessibility:** the mic button toggles as well as holds; status changes are announced; nothing is submitted by voice without a press or Enter.

### 4.6 CommandPalette

Opens with Ctrl/Cmd+K, the status-bar command bar, the phone search button, or the mic. Sections: Do (quiz me, explain, start today's plan), Go to (apps, packs, concepts), Recent. Free text that matches nothing is classified on the device into an action and shown with where it will run before anything happens; actions that change data show a confirm row. **Accessibility:** `role="combobox"` with listbox results, full arrow-key navigation, Escape closes and restores focus.

## 5. Patterns

### 5.1 AI states (used by every app)

| Situation | What the user sees | Copy |
|---|---|---|
| Local model not downloaded | ModelStatus card with progress, and "You can keep studying" | "Getting this device ready for offline tutoring: 42%. You can keep studying. The cloud answers until this finishes." |
| Running on device | StreamText preparing state | "Thinking on this device…" |
| Running in cloud | Same, cloud wording | "Asking the cloud…" |
| Switched to cloud | Result with RunBadge "Switched to cloud" | "This one was too long for your device, so the cloud handled it." |
| Offline, needs cloud | Queued card in place of the result | "You're offline. This will run when you're back online." |
| Rate-limited | Queue item and build step | "Busy right now. We'll retry in a moment." |
| Limit reached | Banner, device features still on | "Your workspace has used this month's cloud allowance. On-device tutoring still works." (second sentence only when this device has offline tutoring ready; the limit is called advisory where admins and teachers see it) |
| Low confidence (practice) | Result with a caution row | "We're not sure about this grade. Check it with the cloud, or send it to your teacher." |
| Graded test answer | Multiple-choice and numeric answers are marked exactly, with no AI. Written answers get a provisional mark on the device; the teacher confirms every mark that counts before results are released | "Written answers get a provisional mark here, and your teacher confirms them." |
| Failed | Inline error with one primary action | "That didn't work." + Try again |
| Language not on device | Cloud badge with reason | "On-device answers are in English, so the cloud answered this one." |

### 5.2 Offline and sync

One sync chip in the status bar: Synced, Syncing…, Offline, Sync needs attention. Offline is shown calmly on `surface-2`, never red, and never as a banner on study screens; banners appear only where an action is blocked (building a pack, cloud extras). A queue chip ("2 waiting") appears when cloud tasks wait (on phone the offline chip carries the count) and opens the Waiting tasks list, where each task can be cancelled. Packs show an "Available offline" tick; packs not yet on the device say so. After reconnecting, a toast confirms offline study has synced.

### 5.3 Empty states

Each empty screen names what will appear and offers the first action plus a sample: "No packs yet. Packs your teacher assigns appear here. You can also add your own notes or open the sample chapter."

### 5.4 Long-running builds

StepProgress with named steps (Reading, Outlining, Writing questions, Drawing diagrams, Recording audio lessons, Checking answers and facts), per-step status and detail, a live list of what's ready so far, and safe to leave: "You can keep working. If you close this tab, we'll pick up where we left off."

### 5.5 Destructive and irreversible actions

Publishing defaults to "Batches I choose". "Anyone with the link" stays off unless an owner turns on "Allow sharing packs by link" in Policy. Joining a workspace or a live room is by invite link or QR code only; there are no typed codes. Publishing a version, removing members and submitting a test use a confirmation dialog that states the consequence and repeats the verb on the button ("Publish to 2 batches", "Remove Meera"). Deleting a pack is soft-delete with an Undo toast.

## 6. Content and voice

- Plain, direct, encouraging without praise inflation. Say what happened and what to do next.
- Second person, sentence case, no exclamation marks, no emoji. The product speaks as "we" and results are impersonal; never "I" (that is a chatbot persona).
- Name things by what people recognise: "On this device", not "ONLY_ON_DEVICE"; "Cloud allowance", not "quota".
- Hints never give the final answer; grades always say why.
- Every cost or saving figure says "estimated"; budget limits are advisory and say so.
- Level-aware tone comes from the subject profile, not from separate UIs.

## 7. Accessibility requirements (WCAG 2.1 AA)

- Full keyboard operation, visible focus (2 px `focus` ring), logical order, skip link to the stage
- Screen-reader names for all controls; one polite live region for AI results and one for sync and model status
- Contrast as in §3.1 in all three themes; no information by color alone (icons and words on every status, numbers on every mastery cell)
- Reflow at 320 px width with no horizontal page scroll (container queries, wrapping buttons and titles); text resizable to 200%
- Overlays use shadcn's Radix Dialog, AlertDialog, Sheet, Drawer, Popover and DropdownMenu: focus moves in and is contained, Escape closes, focus returns, the background is inert, a visible Close exists; `forced-colors` support for selected and checked states
- Single-key shortcuts (reader E, ink P/H/E/L, answers A–D, cards 1–4) only while their component has focus, with a setting to turn them off
- Reduced-motion support; no auto-playing audio
- Typed alternatives for ink and voice; transcripts for audio lessons; captions always on in voice viva
- Reader options: font switch, size 16–22, line spacing (Normal, Relaxed, Loose), theme (System, Light, Dark, High contrast). High contrast is light only at launch; a dark high-contrast theme comes after launch
- Heatmap and concept map have text equivalents (a table with numbers; a list view)

## 8. Open questions

The owner decided the 22 questions from the first round; [review.md](review.md) lists them under "Decisions". Still open:

1. Final palette confirmation (Ink is provisional; Graphite is the alternative and changes only the theme block).
2. The logo mark. The name "Learning OS" is kept for now; a plain ink square with a highlighter stroke stands in for the logo.

Designed defaults from v0 that the owner can still change:

- Whether Today or Library is the learner's home on first run (designed: Today, with an empty state that points to Library actions).
- How much of the trace to show learners versus admins (designed: learners see where, why and timings; admins add model, mode, tokens and estimated cost).
- Mastery scale wording per level (designed: one scale, Not started to Mastered, for every subject).

## 9. Next design steps

1. Owner review of both artifacts, this document, [screen-specs.md](screen-specs.md) and the remaining open questions in [review.md](review.md).
2. Build sessions implement one feature area at a time from the specs, loading `tokens.css` and `components/bundle.css` from the design system into `packages/ui`.
3. Usability check of waves 1–3 with one school learner and one medical student once the study loop runs.
