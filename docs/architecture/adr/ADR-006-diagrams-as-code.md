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

## Amendment (Nov 28, 2026): a visual plan, at most 3 drawn diagrams, free pictures first (C15, decision D5)
**Why:** every unit drew a diagram for every concept, needed or not, and none reused the freely licensed pictures that already exist.

- **Visual plan.** The outline step marks each concept `visual: none | diagram | image | chart`, with a one-line reason, and for `image` a few search words. The prompt asks for `none` unless a picture explains the concept faster than words, so most concepts get none. Outlines made before the plan count as `none`.
- **Pictures first.** For `image`, the app searches Wikimedia Commons: one public request with the outline's search words, not an AI call and not through the Kernel. It keeps only CC0, public domain, CC BY and CC BY-SA (never NC or ND), and only pictures served over https from `upload.wikimedia.org` or `thumb.wikimedia.org`. The pack stores the picture's address, a description and its credit (author, licence, licence link, Commons page). Learn shows the credit under the picture, and a picture without a credit is not shown. After the build, the file is saved on the device, so the unit shows it offline. Searches run only for content that may leave the device (a brief, the outline or the web), never with words from the learner's own material.
- **Drawn diagrams only when marked, at most 3 a unit.** The diagram step runs only for concepts marked `diagram` or `chart`, then for `image` concepts that found no picture, in that order, up to 3 model calls a unit (`MAX_GENERATED_DIAGRAMS`).
- **CSP.** `img-src` adds `https://upload.wikimedia.org https://thumb.wikimedia.org`. `connect-src` adds `https://commons.wikimedia.org` and the same two image hosts (the search and the offline copy). Safety note layer 3 now reads: Google hosts plus these Wikimedia hosts.
- **Unchanged:** SVG and Mermaid are still sanitised in the Pack Builder and again at render time. A picture is an `<img>` (it runs no script), with `referrerpolicy="no-referrer"`, and its links open only https addresses.

### Addendum (Nov 28): course settings, Openverse, pictures in the catalog
- **Settings** (additive `buildPrefs` fields, current behaviour when absent):
  - `diagrams: "auto" | "off"` (a unit can override it with `unit.diagrams`). Off means nothing is drawn.
  - `freePictures` (default on). Off means `image` concepts are drawn instead, within the cap.
  - `kind`: concepts, coding, maths-science, languages or hands-on. It picks the subject profiles a unit is built with.
- **Openverse as a fallback.** When Commons has no fitting free picture, the app asks Openverse (`api.openverse.org`) for public domain or CC0 only, and shows Openverse's own thumbnail. Every lookup, hit or miss, is kept on the device for a week, because the anonymous limit is about 1000 a day. The CSP adds `https://api.openverse.org` to `img-src` and `connect-src`.
- **Pictures in the shared catalog.** A concept's picture (address, description, credit) is published with the concept, so a picture is found once and reused by every learner. A picture from the catalog is checked again before use (https, a known picture host, a complete credit).
