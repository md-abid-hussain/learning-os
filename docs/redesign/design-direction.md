# Design direction: Ink and Signal

**Date:** 2026-11-23 · **Status:** proposal for owner decision
**Mockups:** the published Design artifact (link in the PR and in [build-plan.md](build-plan.md)); boards are drawn at **1440 × 900** (laptop), with phone boards at 390 × 844.
**Related:** [product-spec.md](product-spec.md) · [architecture.md](architecture.md) · the existing [design system](../design/design-system.md), which this replaces for the new app (its accessibility rules stay).

## 1. Direction in one line

Confident, spacious and alive: a warm paper-and-ink base, large readable type, and one colour system that means something. **Teal is the device, indigo is the cloud, and the gradient between them is the product.** Motion explains what the AI is doing (thinking, routing, streaming, building) and is never decoration.

Mood: a well-made editorial tool with a live nervous system. Not a dashboard, not a chat clone.

## 2. Rules that fix the old problems

1. **Laptop first, and not small.** The design is drawn and checked at **1440 × 900**, then verified at **1366 × 768**, **1280 × 800** and **1920 × 1080**, then tablet (768 × 1024) and phone (390 × 844). Body text is **16 px** (17 px for long reading), controls are at least **40 px** tall on laptop and **44 px** on touch, headlines on the first screen are **40 to 56 px**. No screen is shrunk to fit more in; if it does not fit, it scrolls or is split. Content column max width is **1200 px** (reading column 720 px); the shell is fluid.
2. **Fully responsive, by container.** Layouts respond to their container width (container queries, as the old app did), with six checked widths: 390, 768, 1024, 1280, 1440, 1920. Every board in the artifact has a phone counterpart or a stated collapse rule.
3. **Pixel-perfect means measured.** Spacing is on a 4 px grid with a fixed scale (§4), type on a fixed scale, radii and shadows from tokens only. A screenshot of each built screen is compared with its board at 1440 × 900 and 390 × 844 before merge (the pull request lists any intended difference). No raw hex or ad-hoc pixel values in components.
4. **The route is a visual element.** The device/cloud control is in the top bar of every screen and on every AI result (§6).
5. **Accessibility stays.** Text contrast 4.5:1 (3:1 for 24 px and larger), visible focus, keyboard paths, live regions for streaming, and **every animation respects `prefers-reduced-motion`** plus an in-app Motion switch (Full, Reduced, Off). Colour is never the only carrier: device and cloud also differ by icon and label.

## 3. Colour tokens

Light is the default; dark is a first-class theme. All pairs below were chosen to pass 4.5:1 for text on their intended background (recheck with the scripted contrast test when tokens are built).

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#F7F6F2` | `#0B0D12` | app background |
| `--surface` | `#FFFFFF` | `#141821` | cards, sheets |
| `--surface-2` | `#EFEDE7` | `#1B2030` | wells, rails |
| `--ink` | `#0E1116` | `#ECEEF3` | text |
| `--ink-2` | `#4B5463` | `#A8B0C0` | secondary text |
| `--line` | `#DDDAD1` | `#2A3144` | borders |
| `--device` | `#0F766E` | `#2DD4BF` | on-device text and icons |
| `--device-soft` | `#D9F2EE` | `#0F2E2B` | on-device tints |
| `--cloud` | `#4338CA` | `#A5B4FC` | cloud text and icons |
| `--cloud-soft` | `#E4E6FB` | `#1E2250` | cloud tints |
| `--signal` | `linear-gradient(100deg, #14B8A6, #6366F1)` | same | the hybrid gradient: the route beam, focus glow, primary buttons on Home |
| `--accent` | `#0E1116` | `#ECEEF3` | primary buttons are ink, not colour; colour is reserved for routing |
| `--success` `--warn` `--danger` | `#15803D` `#B45309` `#B42318` | `#4ADE80` `#FBBF24` `#F87171` | states |

Rationale: because teal and indigo mean *device* and *cloud* everywhere, a judge learns the language in the first screen and can read every later screen at a glance.

## 4. Type, space, shape

**Type.** Three families, two of them variable, all open licence, self-hosted:
- **Geist Sans** (UI, body): 16/24 body, 14/20 secondary, 12/16 caption (captions only for tertiary info).
- **Instrument Serif** (display accents): 56/60, 40/44, 28/32 for hero lines and course titles, used sparingly (one per screen) for warmth.
- **Geist Mono** (traces, ids, timings): 13/20.
Scale: 12, 14, 16, 18, 20, 24, 28, 40, 56. This replaces the four families the app loads now.

**Space.** 4, 8, 12, 16, 24, 32, 48, 64, 96. Card padding 24; section gap 48; page padding 32 on laptop, 16 on phone.
**Shape.** Radii 8 (controls), 14 (cards), 24 (hero and sheets), 999 (chips). Borders 1 px `--line`; shadows: `0 1px 2px rgb(14 17 22 / .06)` and `0 12px 40px rgb(14 17 22 / .10)` for floating layers.
**Layout.** Shell: left rail 88 px (232 px with labels at ≥ 1280), top bar 64 px, content max 1200 px centred; 12-column grid with 24 px gutters; Study uses a 720 px reading column plus a 360 px "Ask about this" sheet.

## 5. Motion

| Token | Value | Use |
|---|---|---|
| `--dur-fast` | 120 ms | hover, press |
| `--dur-base` | 200 ms | menus, chips |
| `--dur-slow` | 320 ms | sheets, page transitions |
| `--dur-hero` | 600 ms | first-load reveals |
| `--ease-out` | `cubic-bezier(.2,.8,.2,1)` | everything entering |
| Spring | stiffness 260, damping 26 | layout moves, route dot |

Signature motions (each has a static fallback):
1. **Route beam:** a pulse travels between the DEVICE and CLOUD ends of the route control while a call is in flight, then settles on the winner and fills with its colour.
2. **Thinking:** a shimmer on the placeholder lines of the answer (not a spinner), then **streamed text with a soft blur-in** per chunk.
3. **Reading the syllabus:** rows of the outline appear one by one with a stagger, each lighting up as it is recognised (multi-step loader pattern).
4. **Jobs:** a progress ring in the tray; a finished unit slides into the course with a shared-element transition from the job row.
5. **Page transitions:** View Transitions API for card to page; a CSS fallback when unsupported.
6. **Number ticker** on mastery and allowance changes; **spotlight/hover glow** on cards (pointer only).

Budget: the motion layer adds at most **35 kB gzipped** to the app shell; WebGL backgrounds are lazy, desktop-only, off when `prefers-reduced-motion`, on battery saver or on a slow device (measured by the existing device speed check), and have a pure-CSS gradient fallback.

## 6. The route control (first-class component)

States and exact content:

| State | Label | Colour | Detail line |
|---|---|---|---|
| Device, idle | `● On this device` | teal | "Gemma 4 · fast · 1.8 s" |
| Device, running | beam animates toward the dot | teal | live timer |
| Cloud, idle | `☁ Cloud` | indigo | "Gemini · 142 calls left today" |
| Cloud, running | beam animates | indigo | live timer |
| Offline | `◌ Offline` | grey | "2 queued" |
| Downloading model | `↓ Setting up 62%` | teal | progress |

Placement: top bar right, always; in the phone top bar as a compact dot with label. Beside every AI result: a chip with route, time and privacy ("Device · 1.2 s · private"; "Cloud · 3.4 s · web sources"). The sheet it opens is specified in [product-spec.md](product-spec.md) §3.8.

## 7. Libraries

User brief: build the UI on shadcn/ui and animated component collections, specifically **React Bits** or **Aceternity UI**.

| Library | Role | Install route | Licence and caveats |
|---|---|---|---|
| **shadcn/ui** (already in the repo) | Base: dialog, sheet, command, tabs, form, toast, table | `shadcn` CLI; components are copied into the repo | MIT. Keep the Radix primitives and their accessibility. |
| **React Bits** | **Primary** animation layer: text effects, animated content wrappers, spotlight cards, animated list, stepper, a few backgrounds | Registered as `@react-bits` in `apps/app/components.json`; `npx shadcn@latest add @react-bits/<Name>-TS-TW` copies one component (TypeScript + Tailwind variant) into the repo | **Verified 2026-11-24** against `LICENSE.md` in github.com/DavidHDev/react-bits: **MIT + Commons Clause**. Free for personal and commercial use, including in a paid app, and copying components into our app is allowed. Not allowed: selling, sublicensing or redistributing the components themselves (alone, in a bundle or as a port), so we never publish them as a library or template. Keep the copyright notice in each copied file and list the library in the disclosure of third-party code. Some effects need `gsap`, `three` or `ogl`: check each one's dependencies and size. The paid Pro set is not used. |
| **Aceternity UI** | **Secondary**: Placeholders-and-Vanish input (omnibar), Multi-step loader (syllabus reading, jobs), Text generate effect, Spotlight, Hover border gradient, Floating dock (phone), Tracing beam (course timeline) | Registered as `@aceternity` in `apps/app/components.json` (`https://ui.aceternity.com/registry/{name}.json`, also in the shadcn registry directory) | **Verified 2026-11-24**: the site's pricing page offers a **Free plan with "100+ free components", copy and paste, and MCP access**; Pro is a separate paid licence. **No open-source licence file is published** for the free components, so the terms are the site's own: use free components only, never Pro, keep each file's header, never redistribute them. The owner should read the terms at ui.aceternity.com before submission; if in doubt, replace a component with our own `components/fx` version (the wrappers make that a one-file change). |
| **motion** (the `motion` package, formerly Framer Motion) | Spring, layout and shared-element animation under both libraries | `pnpm add motion`, used with `LazyMotion` + `domAnimation` | MIT. About 6 kB for the lazy feature set. |

**Agent tooling for the build sessions (added in P0b: `.mcp.json`, the registries in `apps/app/components.json`, and the `ui-kit` skill at `.claude/skills/ui-kit/SKILL.md`):**
- Add the official **shadcn MCP server** to the project's `.mcp.json` (`npx shadcn@latest mcp init --client claude`), with both registries in `components.json`: `@react-bits` and `@aceternity`. That gives every build session searchable, installable access to both component sets, locally to the project and with no key.
- Do **not** install community Aceternity MCP packages: they are unofficial and run third-party code on developers' machines.
- Add one short project skill, `docs/redesign/ui-kit.md` or a `.claude/skills/ui-kit/SKILL.md`, that lists which component to use for which job (the table in §8), the token names, the reduced-motion wrapper, and the rule "copy a component in, then wrap it; never import effects directly into screens".
- Every copied component lives in `apps/app/src/components/fx/` with a comment of its source, version and licence. A wrapper `<Motion>` (or the `useMotion()` hook) reads the user's Motion setting and `prefers-reduced-motion` and returns static output when off, so screens never branch on it.

## 8. Component list and where each is used

| Component | Source | Used for | Reduced-motion fallback |
|---|---|---|---|
| Omnibar | shadcn `Command` + Aceternity *Placeholders and Vanish Input* | Home and ⌘K: rotating examples ("Paste a syllabus…") | static placeholder |
| Route control + beam | custom (SVG + `motion`) | top bar, every result | colour change only |
| Route sheet | shadcn `Sheet` | device and cloud panel | no animation |
| Streaming text | React Bits *BlurText* idea, custom for streaming | answers, tutor | instant append |
| Shimmer lines | React Bits *ShinyText* / CSS | thinking state | static grey lines |
| Gradient headline | React Bits *GradientText* | Home hero line (one per app) | solid ink |
| Spotlight card | React Bits *SpotlightCard* | course and unit cards | plain card |
| Animated list | React Bits *AnimatedList* | jobs tray, notifications | plain list |
| Stepper | React Bits *Stepper* | syllabus flow (Paste, Review, Build) | static steps |
| Multi-step loader | Aceternity | "Reading your syllabus" | static checklist |
| Count-up / number ticker | React Bits *CountUp* | mastery, allowance, countdown | final value |
| Hover border gradient | Aceternity | primary cards on Home | solid border |
| Tracing beam / timeline | Aceternity | course week timeline | static line |
| Floating dock | Aceternity | phone bottom bar | static bar |
| Aurora background | React Bits *Aurora* (WebGL, lazy) | Home hero only, desktop, capable devices | CSS gradient |
| Citation chip + popover | shadcn `Popover` | answers | n/a |
| Waveform | custom canvas | voice recording | static bar |
| Mind map | existing concept map, restyled | Study Map | no motion |

## 9. Screens drawn in the artifact

At 1440 × 900 unless noted: **Home**, **Syllabus to course**, **Course view**, **Study: Learn**, **Course tutor with citations**, **Extension side panel** (400 × 800 panel beside a page), **Teacher dashboard**, **Device and cloud panel**. Phone (390 × 844) variants of Home and the tutor are included to show the collapse. The mockups are static comps; the motion above is specified here, not drawn.

## 10. Definition of done for any screen

- Matches its board at 1440 × 900 and 390 × 844 (screenshot compared, differences listed).
- Checked at 1366 × 768, 1280 × 800, 1920 × 1080 and 768 × 1024 with no horizontal scroll and no clipped controls.
- Uses tokens only; fonts from the three families only.
- Keyboard path, focus ring, labelled controls, live region for streaming.
- Reduced-motion and Motion-off verified; contrast test green.
- Route chip present on every AI result.

## 11. Visual block catalogue and schema

The tutor, the pack builder and the course roadmap return **data**; the app draws it. All blocks share one envelope and one validator (`packages/schema`, rendered by `packages/visuals`; the rules and the safety model are in [architecture.md §8](architecture.md#8-visual-blocks-render-ai-output-safely)).

### 11.1 Catalogue

| `type` | Draws | Library (licence, size, a11y, reduced motion) | Runs on | Caps |
|---|---|---|---|---|
| `flow` | Flowcharts, process diagrams, dependency graphs, course roadmaps, mind and concept maps (`layout`: `tree`, `radial`, `dag`) | **React Flow** (`@xyflow/react`, MIT, about 45 kB gz, lazy) with **dagre** for layout (MIT, about 10 kB). Keyboard-focusable nodes, labels as text. Edge and node animations off when reduced. | Device ≤ 12 nodes; cloud above | 60 nodes, 120 edges, no cycles for `dag` |
| `mermaid` | Quick sequence, state, class, ER and flow diagrams from source text | **Mermaid** (MIT, about 600 kB, lazy, `securityLevel: "strict"`); only offered when `flow` does not fit (sequence, ER) | Device (short) or cloud | 4 KB source, diagram types whitelisted |
| `chart` | line, bar, area, scatter, pie, progress | **Recharts** (MIT, about 90 kB gz, lazy). Colour-blind-safe palette, data table fallback. | Device ≤ 30 points; cloud above | 8 series, 200 points |
| `math` | Display and inline maths | **KaTeX** (MIT, already in the repo, `trust: false`) | Device | 2 KB |
| `plot` | Function plots, points, vectors, regions on axes | **Mafs** (MIT, about 40 kB, lazy); expressions parsed by a safe maths parser (`mathjs` restricted scope or `expr-eval`), never `eval` | Device (1 to 3 functions) or cloud | 6 functions, domain bounded, finite-value check |
| `geometry` | Points, segments, circles, polygons, angles with labels | **Mafs** (same chunk) | Cloud (correctness matters), device for simple shapes | 40 objects |
| `code` | Syntax-highlighted code with line highlights; optional **Run** | **Shiki** (MIT, lazy, per-language chunks). JS run in a sandboxed iframe; Python in **Pyodide** inside the CPU worker (about 10 MB, downloaded on the first Run, cached) | Device for snippets; cloud for programs | 200 lines, 12 KB |
| `table` | Comparison tables | shadcn `Table` | Device | 12 columns, 50 rows |
| `timeline` | Events in order | custom (CSS) | Device | 30 events |
| `steps` | Worked example whose steps **fade out** as the learner improves (faded worked examples) | custom + `motion` | Device | 12 steps |
| `sim` | A small interactive simulation chosen from **our own** whitelist (`sorting`, `graph-search`, `projectile`, `pendulum`, `rc-circuit`, `cache`) with bounded parameters | custom React components (our code; the model only picks `sim` and parameters) | Device | numeric bounds per sim |
| `cards` | Flashcards the learner can add to spaced repetition | app component | Device | 20 cards |
| `quiz` | A short quiz the learner can answer inline | app component, graded with the existing rubric path | Device | 10 questions |
| `callout` | Key point, warning, tip | shadcn `Alert` | Device | 400 chars |

### 11.2 Schema (envelope and two representative blocks; the full union lives in `packages/schema`)

```ts
const Id = z.string().regex(/^[a-z0-9_-]{1,40}$/);
const Text = z.string().max(240);                       // plain text, no HTML

const FlowBlock = z.object({
  type: z.literal("flow"),
  layout: z.enum(["tree", "radial", "dag"]).default("dag"),
  title: Text.optional(),
  nodes: z.array(z.object({
    id: Id, label: Text, kind: z.enum(["step", "decision", "concept", "unit", "start", "end"]).default("step"),
    detail: z.string().max(600).optional(),
    link: z.object({ unitId: Id }).optional(),            // links only to our own ids
  })).min(1).max(60),
  edges: z.array(z.object({ from: Id, to: Id, label: Text.optional() })).max(120),
}).refine(noDanglingEdges).refine(noCyclesWhenDag);        // checked in code

const PlotBlock = z.object({
  type: z.literal("plot"),
  title: Text.optional(),
  x: z.object({ min: z.number(), max: z.number(), label: Text.optional() }),
  y: z.object({ min: z.number(), max: z.number(), label: Text.optional() }).optional(),
  functions: z.array(z.object({ expr: z.string().max(120), label: Text.optional() })).min(1).max(6),
}).refine(exprsParseAndAreFiniteOverDomain);               // safe parser + sampling

export const VisualEnvelope = z.object({
  v: z.literal(1),
  blocks: z.array(z.discriminatedUnion("type", [FlowBlock, PlotBlock, /* chart, math, code, table, timeline, steps, sim, cards, quiz, callout, mermaid, geometry */])).max(12),
});
```
The same definition is converted to JSON Schema for the model's constrained output. Unknown `type`, extra keys, over-cap values and any string containing markup are rejected; a rejected block renders a "couldn't draw this" card and the written answer is unaffected.

### 11.3 Motion for visuals
`flow` nodes appear in a stagger along the edges (topological order) and a selected path pulses; charts draw in over 600 ms; `steps` fade and collapse as mastery rises; `sim` runs only while visible. All off or instant when motion is reduced.

## 12. Redesign, Nov 28: from template to tool

**Why.** On Nov 27 the owner called the UI poor. Measured against Anthropic's frontend-design checklist of generated-design defaults, the app matched almost all of them:
- a warm cream background with a high-contrast serif display;
- one word picked out in a different style in the hero ("What are we *learning* today?");
- ALL-CAPS tracked labels above every section;
- "A · B · C" meta strings;
- monospace for small data labels;
- every block in an identical rounded card with a soft shadow and a pointer glow;
- gradient washes behind heroes;
- a slide-up reveal on every section.

This section replaces §3 and §4 wherever they disagree.

**Subject, audience, job.** A study tool for students and self-learners. Its main job: ask, learn and practise while an agent does visible work. It should feel like a precise study instrument, not an editorial magazine and not a SaaS dashboard.

**Palette.** Four base colours and one bold one:

| Token | Light | Dark | Role |
|---|---|---|---|
| `--paper` | `#F5F6F8` | `#0E1018` | app background: cool paper, not cream |
| `--surface` / `--surface-2` | `#FFFFFF` / `#ECEEF2` | `#161926` / `#1F2333` | panels / wells and hovers |
| `--ink` / `--ink-2` | `#161A2B` / `#535B70` | `#E9EBF2` / `#A3A9BC` | blue-black fountain-pen ink; secondary text |
| `--line` | `#DEE1E8` | `#2B3044` | borders and dividers |
| `--mark` / `--mark-soft` | `#FFE45C` / `#FFF5BF` | `#F2D64B` / `#3A3417` | **the highlighter**: the one bold colour |

- The highlighter marks what is active (the nav row), selected (text selection) and saved (Learn highlights), and it is the stroke in the product mark.
- It is a fill under dark ink (`#161A2B` in both themes) or a soft fill under theme ink. It is never a text colour. `tokens.test.ts` checks both pairs.
- Teal and indigo keep exactly one meaning, device and cloud, and appear only on route UI.
- Focus rings and links are ink, not indigo.

**Type.**
- **Geist** for the interface. Headings are semibold, sentence case, tracking -0.02em, on a 1.25 scale: `text-h1` 30/36 (page title), `text-h2` 24/30, `text-h3` 20/26, then body 16, small 14, caption 12.
- **Literata**, a face drawn for long reading on screens, for lesson, answer and note text. It is applied by the shared `Markdown` block (`font-reading`), so lessons read like a good textbook and the chrome stays quiet.
- Instrument Serif is removed. `font-serif` remains only as an alias for the heading style, so older screens keep working until their pass.
- Monospace only for code, ids, keys and timings.

**Layout.**
- A dense tool shell: a 240 px sidebar with 36 px rows, a sentence-case "Courses" group with monogram tiles, and device status as one line. A 56 px top bar with "Ask anything" and the keyboard shortcut.
- Pages: title, then actions on the same line, then content. Groups of items are **rows in one bordered panel** (`divide-y`), not a card per item. Cards are for separate objects such as units.
- Radii by hierarchy: 8 for controls, 12 for panels and cards, 16 for sheets. No card shadows (border only); a float shadow only for menus and sheets.

**Motion.** Movement only where something is happening: the agent's steps, streaming text, the route beam, build progress, and responses to what the learner did.
- `Reveal` is a plain 200 ms fade with no rise and no stagger; `InView` renders immediately.
- No pointer spotlights, gradient borders or aurora washes.

**Writing.** Sentence case everywhere. No eyebrow labels unless they carry information. Meta goes in separate spans with a gap, or plain commas, never mid-dots. Buttons say exactly what happens.

**Rules for every screen pass** (sessions apply these to their own screens):
1. Delete `font-serif` and display sizes (`text-[26px]` and the like); use `text-h1`, `text-h2` or `text-h3` with `font-semibold`.
2. Delete `uppercase tracking-*` labels. Until each screen is cleaned up, a global rule renders them as sentence-case labels.
3. Replace "A · B · C" strings.
4. Turn card-per-item lists into one panel of rows.
5. Remove decorative motion.
