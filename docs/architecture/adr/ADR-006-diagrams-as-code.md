# ADR-006: Diagrams as code by default, generated images as an extra

**Status:** Proposed
**Date:** 2026-11-19
**Deciders:** Project owner

## Context
Packs need diagrams. Image-generating models require billing, which is only available through the quota account until about Nov 24. Judging happens after that. Media must be small enough for Firestore chunks.

## Decision
The default diagram path is text: `gemini-4-hydrogen` writes SVG or Mermaid, which is sanitised and stored as text. Image diagrams from Nano Banana models are an optional enrichment, used for the demo packs while credits last and stored as compressed WebP.

## Options Considered

### Option A: SVG/Mermaid from a text model
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium: validation and sanitising |
| Cost | Free tier |
| Scalability | Small, cacheable, themeable |
| Team familiarity | High |

**Pros:** Works during judging; crisp at any size; editable by teachers; adapts to dark mode; a few KB each.
**Cons:** Schematic rather than illustrative; models sometimes emit invalid SVG.

### Option B: Generated images only
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | Billing required |
| Scalability | 100–300 KB each |
| Team familiarity | High |

**Pros:** Rich illustrations.
**Cons:** Stops working when credits end; text in images can be wrong; not editable.

### Option C: No generated diagrams
| Dimension | Assessment |
|-----------|------------|
| Complexity | None |
| Cost | Zero |
| Scalability | n/a |
| Team familiarity | n/a |

**Pros:** No risk.
**Cons:** Weaker packs for visual subjects.

## Trade-off Analysis
A feature that breaks during judging is worse than a plainer one that works. Option A is the dependable base; Option B adds polish to demo content without becoming a dependency.

## Consequences
- Easier: free-tier operation, theming, small packs.
- Harder: strict SVG allowlist and a render check before accepting a diagram.
- Revisit: image diagrams as a paid-plan feature.

## Action Items
1. [ ] SVG sanitiser profile and render validation
2. [ ] Generate image diagrams for the three demo packs before ~Nov 24 and store them in the main project
3. [ ] Remote Config flag `diagrams.image.enabled`

## Safety note (MD-334, MD-417)
Model-written diagrams are untrusted text at every step, in three layers:
1. **Pack Builder** (`packages/pack-builder/src/diagrams.ts`): strict SVG allowlist, size and element limits; a failing diagram is rejected, not repaired.
2. **Render time** (`apps/app/src/components/content/sanitizeSvg.ts` for SVG, `visuals/blocks/MermaidView.tsx` `cleanMermaidSvg` for Mermaid output): DOMPurify again, because a pack can come from an import or an older build. No script, style element (SVG), image, foreignObject, animation (`animate`, `animateTransform`, `animateMotion`, `set`), link, event handler or reference that leaves the drawing; `href` may only point at `#id`. Mermaid runs at `securityLevel: "strict"` with plain labels, and its CSS is refused if it contains a loader (`url()` to anything but `#id`, `@import`, `@font-face`, `image-set`) or any backslash or entity, which could spell one. Both have malicious-fixture tests.
3. **The page's CSP** (`firebase.json`): `img-src` and `connect-src` list only the app itself and Google hosts, so a missed loader still cannot reach an arbitrary host.

Code the learner chooses to run goes to a separate frame (`sandbox="allow-scripts"`, opaque origin, `default-src 'none'` CSP, blob Worker with network APIs removed, 5 s limit); the app accepts messages only from that frame's window. The extension's inbox is reachable only from the origins in `externally_connectable`, and its handler checks the sender's origin against the same list again; production builds omit `http://localhost/*`.

Mermaid source is also refused when it contains `@{`, `url(`, a `click`/`callback`/`link` statement or a directive; the words "click" and "link" inside a label are fine. The Pack Builder prompts that ask for these diagrams are JSON files in the repository (`prompts/pack-builder`) that the app passes in with each call; there are no server-side prompt templates (ADR-001, ADR-005, ADR-010), so no prompt can be changed without a code change.
