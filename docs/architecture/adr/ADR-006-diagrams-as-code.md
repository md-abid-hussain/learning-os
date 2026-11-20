# ADR-006: Diagrams as code by default, generated images as an extra

**Status:** Proposed
**Date:** 2026-11-19
**Deciders:** Project owner

## Context
Packs need diagrams. Image-generating models require billing, which is only available through the quota account until about Nov 23. Judging happens after that. Media must be small enough for Firestore chunks.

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
2. [ ] Generate image diagrams for the three demo packs before ~Nov 23 and store them in the main project
3. [ ] Remote Config flag `diagrams.image.enabled`
