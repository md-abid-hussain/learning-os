---
name: ui-kit
description: How to build screens and add components in apps/app (Learning OS, "Ink and Signal"). Use before adding a route, a screen, a shadcn, React Bits or Aceternity component, or any animation to apps/app.
---

# ui-kit: building in `apps/app`

Design source of truth: [design-direction.md](../../../docs/redesign/design-direction.md) (tokens, type, motion, route control, definition of done) and the mockups (Design artifact linked from [build-plan.md](../../../docs/redesign/build-plan.md)). This skill is the how-to.

## Add a route and a screen

1. Make `apps/app/src/features/<feature>/` (stay inside the folder your package owns, build-plan §3).
2. Write the screen as a route module that **exports `Component`**: `export function Component() { useTitle("Library"); return … }`. Call `useTitle` so the tab title follows the route.
3. Add `features/<feature>/routes.ts`:
   ```ts
   import type { RouteObject } from "react-router";
   export const routes: RouteObject[] = [{ path: "library", lazy: () => import("./LibraryPage") }];
   ```
   Child routes (`study/learn`) go in the same array. The stub for your feature already exists for the five destinations; replace its page, keep the path.
4. A **new** feature folder also needs one import and one spread in `src/routes/index.tsx` (a shared file: small PR, flag "shared").
5. Nav entries live in `src/shell/nav.ts`. The rail's course list is `useRailCourses()` there.
6. Pages render inside a 1200 px column that the shell provides. A reading page adds `max-w-[720px]`. Do not add page padding or a second `<main>`.

## Tokens (never raw hex or ad-hoc px)

Colours are Tailwind utilities from `src/index.css`: `bg-paper bg-surface bg-surface-2 text-ink text-ink-2 border-line`, routing colours `text-device bg-device-soft text-cloud bg-cloud-soft` (teal = device, indigo = cloud; always pair with an icon or label), states `text-success text-warn text-danger`. The gradient is `var(--signal)` (fill) or `.text-signal` (text). Primary buttons are ink, not colour.
Type utilities: `text-caption text-small text-body text-mono text-h3 text-h2 text-h1`; `font-sans` (Geist), `font-serif` (Instrument Serif, one display line per screen), `font-mono` (Geist Mono: traces, ids, timings). Radii `rounded-control` (8) `rounded-card` (14) `rounded-sheet` (24); shadows `shadow-card` `shadow-float`. Spacing on the 4 px grid (Tailwind steps). Dark theme is the `.dark` class; token pairs and contrast are tested in `src/tokens.test.ts` (change `tokens.ts` and `index.css` together).

## Which component for which job

| Job | Use |
|---|---|
| Button, chip, sheet, route chip | `components/ui/` (`Button`, `Chip`, `Sheet*`, `RouteChip`) |
| Dialog, tabs, command, popover, table, form, toast | shadcn: `npx shadcn@latest add <name>` (or the shadcn MCP), then restyle to tokens |
| Enter animation, staggered lists | `<Reveal index={i}>` |
| Hero word | `<GradientText>` (React Bits GradientText; one per app) |
| Numbers that change (mastery, allowance, countdown) | `<CountUp value>` (React Bits CountUp) |
| Cards with pointer glow | `<SpotlightCard>` (React Bits; give it flex and gap classes directly) |
| Omnibar input | `<OmnibarInput>` (Aceternity Placeholders and Vanish Input) |
| Primary call to action | `<HoverBorderGradient>` (Aceternity) |
| Work in progress label | `<ShinyText>` (React Bits) |
| Hero background | `<AuroraBackdrop>` (React Bits Aurora, lazy, desktop only) |
| Streamed answer text | `<StreamText text>` inside `aria-live="polite"` |
| Thinking state | `<ShimmerLines>` (not a spinner) |
| Route beam | `<PulseBeam active tone>` (P8 composes the control) |

Open `/dev/kit` in `pnpm --filter @learning-os/app dev` (development only) to see all of them and switch Motion.

## Motion rules

- **Never hardcode screen content: read it from the device database (`@/data/hooks`) and derive it in a pure, tested function (see `data/home.ts`). Screens never check reduced motion themselves.** Use the fx components, or `useMotion()` (`full` for travel, blur, springs and loops; `fades` for plain fades). The Motion setting (Full, Reduced, Off) and `prefers-reduced-motion` are resolved in `lib/motion.tsx`; `<html data-motion>` also stops CSS animation in Reduced and Off.
- Durations and easing: `dur`, `ease`, `spring` exported from `lib/motion.tsx` (120, 200, 320, 600 ms; spring 260 / 26). Animate `opacity` and `transform` only.
- Use `m.div` from `motion/react` (the app uses `LazyMotion` with `strict`); never import `motion.div`.
- Every animation needs a static fallback and must not be the only carrier of meaning.

## Adding a React Bits or Aceternity component

1. `.mcp.json` registers the shadcn MCP; `components.json` has the `@react-bits` and `@aceternity` registries. Search and add through the MCP, or by hand: `npx shadcn@latest add @react-bits/<Name>-TS-TW` or `@aceternity/<name>`. Use only free components. Check the licence table in [design-direction.md §7](../../../docs/redesign/design-direction.md#7-libraries) first.
2. Put the copied file in `apps/app/src/components/fx/vendor/<Name>.tsx` (not `components/ui/`). First lines: a comment with source, registry name, date copied and licence. Swap raw colours for tokens.
3. **Wrap it**: add `components/fx/<Name>.tsx` that reads `useMotion()` and renders a static version when `!full`, and export only the wrapper from `components/fx/index.ts`. Screens import from `@/components/fx`, never from `vendor/`.
4. Lazy-load anything heavy (WebGL, gsap, three) with `React.lazy`, desktop only, and keep a CSS fallback. The motion layer budget is 35 kB gzipped in the shell.
5. No community Aceternity MCP packages (unofficial, run third-party code). Do not install paid (Pro) components.

## Accessibility (ordinary PRs)

Everything reachable by keyboard with a visible focus ring (global `:focus-visible`), every icon-only control has `aria-label`, decorative icons `aria-hidden`, text at least 4.5:1, touch targets 44 px (40 px on laptop), streamed text in a live region, one `<h1>` per page.

## Check before you open the PR

`pnpm --filter @learning-os/app test typecheck build`, then walk the screen at 1440 × 900 and 390 × 844 (preview on port 5180 or higher, never 5173, 5174, 9222 to 9224), with Motion Full, Reduced and Off, keyboard only once, and read the console.
