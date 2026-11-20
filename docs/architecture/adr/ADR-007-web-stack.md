# ADR-007: Web stack

**Status:** Proposed
**Date:** 2026-11-19
**Deciders:** Project owner

## Context
The web app is the primary surface and must be an installable, offline-capable PWA, share code with a Chrome extension, and be built quickly by one person with AI coding assistance. It is hosted on Firebase Hosting (static) because Firebase App Hosting for SSR frameworks needs Blaze.

## Decision
TypeScript monorepo (pnpm workspaces). React + Vite single-page app with `vite-plugin-pwa` (Workbox). State with Zustand; local data with Dexie (IndexedDB); validation with Zod; styling with CSS variables for tokens plus Tailwind utilities; shadcn/ui components (Radix primitives, themed through those variables) as the single UI library, with lucide icons. Components shadcn/ui doesn't cover (ink canvas, dictation field, streaming text, hint ladder, flashcard, mastery meter, concept map) are built by hand on the same tokens. Supporting libraries: KaTeX (formulas), Mermaid and DOMPurify (diagrams), `perfect-freehand` (ink), `ts-fsrs` (scheduling), pdf.js (PDF splitting). Tests: Vitest, Playwright, Firebase Emulator Suite.

## Options Considered

### Option A: React + Vite SPA
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | Free static hosting |
| Scalability | Fine for an app-like product |
| Team familiarity | High; best AI-assistant support |

**Pros:** Static deploy on Spark; simple PWA and extension builds from shared packages; fast dev loop.
**Cons:** No SSR for the marketing page (not needed).

### Option B: Next.js on Firebase App Hosting
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Cost | Blaze required |
| Scalability | High |
| Team familiarity | High |

**Pros:** SSR, routing conventions.
**Cons:** Billing; server features unused by an offline-first app.

### Option C: Angular or Flutter Web
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Cost | Free |
| Scalability | Fine |
| Team familiarity | Lower |

**Pros:** Flutter would share code with mobile.
**Cons:** Flutter Web is weaker for text-heavy reading, ink and extension reuse; on-device web support in those SDK bindings is less proven.

## Trade-off Analysis
An offline-first app gains nothing from SSR, and static hosting keeps the project on Spark. Android is built natively in Kotlin because the on-device SDK there is Kotlin-first; the pack format and prompts are shared, not the UI code.

## Consequences
- Easier: one build for web and desktop PWA; shared packages for the extension.
- Harder: Android UI is a separate codebase.
- Revisit: a shared UI layer if mobile becomes the primary surface.

## Action Items
1. [ ] Scaffold monorepo: `packages/{kernel,pack-schema,learner-model,ui}`, `apps/{web,extension}`
2. [ ] PWA manifest, service worker, offline shell
3. [ ] CI: typecheck, unit tests, rules tests
