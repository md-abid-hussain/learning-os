# Learning OS: Product Design Foundations and Design System

**Date:** 2026-11-19 · **Status:** Foundation (v0), to be refined with screen designs
**Related:** [System design](../architecture/system-design.md) · [Feature map](../../design/feature-map.html)

---

## 1. Design principles

1. **A desk, not a chatbot.** The product is a workspace with tools. AI shows up inside tasks (a hint, a grade, a cleaned-up sentence), never as an empty chat box to figure out.
2. **Always say where it ran.** Every AI result carries a small badge: on-device, cloud, or queued. This builds trust and makes the product's core advantage visible.
3. **Never blocked.** Reading, flashcards and multiple-choice practice work with no AI and no network. AI states are designed for failure first.
4. **One system for a 12-year-old and a medical resident.** Density, explanation level and tone adapt through subject profiles; the layout and components stay the same.
5. **Hands free to think.** Pen and voice are first-class inputs wherever text is.

## 2. Information architecture

### 2.1 OS shell

| Region | Desktop / tablet landscape | Phone |
|---|---|---|
| **Dock** | Left rail: apps for the current role | Bottom bar: 4 apps + More |
| **Status bar** | Top: workspace switcher, command bar (Ctrl/Cmd+K), connection, local-model state, queue count, account | Top: workspace switcher, status icon, account |
| **Stage** | Current app | Current app |
| **Side panel** | Contextual: hints, notes, trace details | Bottom sheet |

### 2.2 Navigation by role

- **Learner:** Today · Library · *Pack* (Learn, Practice, Cards, Map) · Snap & Solve · Notes · Planner · Progress
- **Teacher:** Home · Library · Pack Builder · Batches · Assignments · Tests · Insights
- **Admin:** Members · Usage & savings · Policy · Plan

Roles add destinations; they never change where shared things live. Switching workspace changes the data, not the layout.

### 2.3 Screen inventory (by build wave)

| Wave | Screens |
|---|---|
| 1 | Sign-in, guest start, workspace switcher, empty Today, command palette, device readiness |
| 2 | Add sources, build progress, pack review (concept, question, diagram editors), publish, library |
| 3 | Today, pack home, Learn (reader), Practice (question, grade result), Cards, Snap & Solve, Progress |
| 4 | Batches, assignment, Insights heatmap, test builder, test taking, Usage & savings |
| 5 | Ink canvas, dictation overlay, teach-back, concept map |
| 6–7 | Listen player, Research, Doubt chat, Voice viva, Hybrid Lab, extension side panel |

## 3. Design tokens

Direction: a calm study desk. Cool paper neutrals with a slight blue bias, ink-indigo for actions, and **highlighter yellow** used only as a mark (highlights, selection, streaks), the one detail borrowed from how people actually study.

### 3.1 Color

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F6F7F9` | `#0F1218` | App background |
| `--surface` | `#FFFFFF` | `#161B23` | Cards, panels |
| `--surface-2` | `#EEF0F4` | `#1D232D` | Insets, hover |
| `--border` | `#DDE1E8` | `#2A313D` | Hairlines |
| `--text` | `#151A22` | `#E7EAF0` | Primary text |
| `--text-muted` | `#5B6473` | `#9AA3B2` | Secondary text |
| `--primary` | `#2F4FD8` | `#8FA3FF` | Actions, links, focus |
| `--primary-contrast` | `#FFFFFF` | `#0F1218` | Text on primary |
| `--mark` | `#FFE45C` | `#6B5A00` | Highlighter background only, never text |
| `--success` | `#11795A` | `#5FD3A6` | Correct, mastered |
| `--warning` | `#9A5B00` | `#F2B45A` | Needs review, queued |
| `--danger` | `#B3261E` | `#FF8A80` | Wrong, destructive |
| `--run-device` | `#11795A` on `#DFF3EA` | `#5FD3A6` on `#123227` | On-device badge |
| `--run-cloud` | `#1F5FBF` on `#E2ECFB` | `#7FB0FF` on `#14243D` | Cloud badge |
| `--run-queued` | `#9A5B00` on `#FBEED6` | `#F2B45A` on `#352711` | Queued badge |

Rules: semantic colors are never the only signal (pair with an icon or label). Text contrast meets 4.5:1; large text and UI boundaries 3:1. Mastery uses a 5-step single-hue scale plus a numeric label.

### 3.2 Typography

| Role | Family | Use |
|---|---|---|
| Display | Sora 600/700 | Page titles, numbers |
| UI | Inter 400/500/600 | Controls, labels, tables |
| Reading | Source Serif 4 400/600 | Long explanations in the reader (user can switch to Inter) |
| Mono | JetBrains Mono 400/500 | Code, traces, data |

Scale (px): 12 · 13 · 14 · 16 · 18 · 20 · 24 · 30 · 36. Reader body 17/1.65, max 68 characters. UI body 14/1.5. Formulas via KaTeX at 1.05em. Tabular numerals in tables and meters.

### 3.3 Spacing, radius, elevation, motion

| Category | Values |
|---|---|
| Spacing (4 px base) | 2 · 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64 |
| Radius | 4 (inputs, chips) · 8 (cards) · 12 (panels, dialogs) · 999 (pills) |
| Elevation | 0 flat · 1 hairline border · 2 popover shadow · 3 dialog shadow |
| Motion | 120 ms (hover, press) · 200 ms (panels) · 320 ms (page) · ease-out; all removed under `prefers-reduced-motion` |
| Breakpoints | phone < 600 · tablet 600–1024 · desktop > 1024 |
| Targets | 44 × 44 px minimum touch; 24 px minimum pointer |

## 4. Components

### 4.1 Core set

| Group | Components |
|---|---|
| Actions | Button (primary, secondary, ghost, danger; sm/md/lg), IconButton, Link |
| Inputs | TextField, TextArea, Select, Checkbox, Radio, Switch, UploadDropzone, DictationField, InkCanvas |
| Navigation | Dock, StatusBar, WorkspaceSwitcher, Tabs, Breadcrumb, CommandPalette |
| Containers | Card, Panel, Dialog, Sheet, Popover, Tooltip |
| Feedback | Toast, Banner, Progress (bar, ring), Skeleton, EmptyState, StepProgress |
| Data | Table, List, Heatmap, MasteryMeter, Stat |
| Learning | ConceptChip, QuestionCard, HintLadder, FlashCard, RubricResult, ReaderBlock, DiagramFrame, AudioPlayer |
| AI | RunBadge, StreamText, TraceDrawer, ModelStatus, QueueIndicator |

Every component defines: default, hover, focus-visible, active, disabled, loading and error states; keyboard behaviour; and its ARIA role.

### 4.2 New component: RunBadge

**Problem:** users and judges need to see where each AI result ran without reading a log.

| Property | Type | Default | Description |
|---|---|---|---|
| `target` | `device \| cloud \| queued \| none` | required | Where it ran |
| `reason` | string | none | Shown in tooltip: "offline", "needs web search", "too long for this device" |
| `fellBack` | boolean | false | Adds "switched to cloud" |
| `size` | `sm \| md` | `sm` | |

| State | Behaviour |
|---|---|
| device | Green chip, chip icon, "On this device" |
| cloud | Blue chip, cloud icon, "Cloud" |
| queued | Amber chip, clock icon, "Will run when online" |
| Activated (click/Enter) | Opens TraceDrawer with model, latency, estimated cost saved |

**Accessibility:** `role="status"` when it appears with a result; label includes target and reason; never color alone.

### 4.3 New component: StreamText

**Problem:** on-device and cloud responses arrive token by token and can be interrupted.

| State | Behaviour |
|---|---|
| Preparing | Text label within 400 ms: "Thinking on this device…" (no bare spinner) |
| Streaming | Text appends; a Stop button is available; no layout jump (reserved min-height) |
| Done | RunBadge appears; actions (copy, simpler, example) fade in |
| Interrupted | Partial text kept with "Stopped" and Retry |
| Failed | Inline message with next step: Retry, Run when online, or Use cloud |

**Accessibility:** container is `aria-live="polite"` with `aria-busy` while streaming; announces once on completion, not per token.

### 4.4 New component: InkCanvas

| Property | Type | Default | Description |
|---|---|---|---|
| `tools` | pen, highlighter, eraser, lasso | all | |
| `background` | blank, ruled, grid, image | ruled | Image for diagram labelling |
| `onSubmit` | `(png, strokes) => void` | required | PNG for the model, strokes for replay |
| `palmRejection` | boolean | true | Ignore touch while a pen is in range |

Behaviour: pressure-sensitive strokes, undo/redo, two-finger pan and zoom, autosave of strokes. **Accessibility:** every ink question offers a typed-answer alternative; tools are keyboard reachable; canvas has a text description of its purpose.

### 4.5 New component: DictationField

Any TextField or TextArea gains a mic button and a push-to-talk key (hold Ctrl+Space). States: idle → listening (level meter) → cleaning up (raw text shown faintly, then replaced) → done (Undo restores the raw transcript). Spoken commands are shown as chips before they apply. **Accessibility:** the mic button toggles as well as holds; status changes are announced; nothing is submitted by voice without confirmation.

### 4.6 New component: CommandPalette

Opens with Ctrl/Cmd+K or the mic. Sections: go to (apps, packs, concepts), do (quiz me, explain, start today's plan), recent. Free text that matches nothing is classified on-device into an action. **Accessibility:** `role="combobox"` with listbox results, full arrow-key navigation, Escape closes and restores focus.

## 5. Patterns

### 5.1 AI states (used by every app)

| Situation | What the user sees | Copy |
|---|---|---|
| Local model not downloaded | ModelStatus card with size, progress, and "You can keep studying" | "Getting your device ready for offline tutoring: 42%" |
| Running on device | StreamText preparing state | "Thinking on this device…" |
| Running in cloud | Same, cloud wording | "Asking the cloud…" |
| Switched to cloud | Result with RunBadge `fellBack` | "This one was too long for your device, so the cloud handled it." |
| Offline, needs cloud | Queued card in place of the result | "You're offline. This will run when you're back online." |
| Rate-limited | Queued card | "Busy right now. We'll retry in a moment." |
| Limit reached | Inline notice, device features still on | "Your workspace has used this month's cloud allowance. On-device tutoring still works." |
| Low confidence | Result with a caution row | "I'm not sure about this grade. Check with the cloud or send it to your teacher." |
| Failed | Inline error with one primary action | "That didn't work. Try again" |

### 5.2 Offline and sync

A single status icon in the StatusBar: synced, syncing, offline (with count of queued items), attention needed. Offline is a normal state shown calmly, never as an error banner. Packs show an "available offline" tick.

### 5.3 Empty states

Each empty screen names what will appear and offers the first action plus a sample: "No packs yet. Add your notes or a PDF, or open the sample chapter."

### 5.4 Long-running builds

StepProgress with named steps (Reading, Outlining, Writing questions, Drawing diagrams, Checking answers), per-step status, and safe to leave: "You can keep working. We'll pick up where we left off if you close this tab."

### 5.5 Destructive and irreversible actions

Publishing a version and removing members use a confirmation dialog that states the consequence. Deleting a pack is soft-delete with undo.

## 6. Content and voice

- Plain, direct, encouraging without praise inflation. Say what happened and what to do next.
- Name things by what people recognise: "On this device", not "ONLY_ON_DEVICE"; "Cloud allowance", not "quota".
- Hints never give the final answer; grades always say why.
- Level-aware tone comes from the subject profile, not from separate UIs.

## 7. Accessibility requirements (WCAG 2.1 AA)

- Full keyboard operation, visible focus, logical order, skip link to the stage
- Screen-reader names for all controls; live regions for AI results and sync status
- Contrast as in §3.1; no information by color alone
- Reflow at 320 px width; text resizable to 200%
- Reduced-motion support; no auto-playing audio
- Typed alternatives for ink and voice; captions/transcripts for audio lessons
- Reader options: font switch, size, line spacing, high-contrast theme

## 8. Open questions

1. Final product name and logo mark.
2. Whether Today or Library is the learner's home on first run.
3. How much of the trace (model name, token counts) to show learners versus admins.
4. Mastery scale wording per level (school vs professional).

## 9. Next design steps

1. Publish these tokens and components as a living design system (Design System artifact).
2. Design the wave 1–3 screens on a canvas (Design artifact) at desktop, tablet and phone sizes.
3. Run a UX copy pass, an accessibility review and a design critique on those screens before building them.
