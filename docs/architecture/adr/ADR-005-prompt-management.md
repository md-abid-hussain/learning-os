# ADR-005: Prompts in Remote Config, with server prompt templates for Pack Builder

**Status:** Proposed
**Date:** 2026-11-19
**Deciders:** Project owner

## Context
Firebase's production checklist strongly recommends controlling model names and prompts from the cloud. Server prompt templates protect prompts and are updated without a release, but they are in Preview and not supported in hybrid mode or with the Live API. Prompts must be shared by web and Android.

## Decision
- Hybrid and on-device prompts, model names, token budgets, subject profiles and feature flags: Remote Config, with bundled defaults for offline first launch.
- Cloud-only Pack Builder prompts: server prompt templates, with template IDs stored in Remote Config.
- `prompts/` in the repo is the source of truth, deployed by script.

## Options Considered

### Option A: Remote Config + server templates (split)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Cost | Zero |
| Scalability | Good |
| Team familiarity | Medium |

**Pros:** Uses each tool where it is supported; no release needed for changes; follows the production checklist.
**Cons:** Two mechanisms; hybrid prompts are readable by clients.

### Option B: Prompts hard-coded in the client
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | Zero |
| Scalability | Poor: every change is a release, per platform |
| Team familiarity | High |

**Pros:** Simple, works offline trivially.
**Cons:** Against the checklist; Android and web drift apart.

### Option C: Server prompt templates only
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | Zero |
| Scalability | Good |
| Team familiarity | Low |

**Pros:** Prompts protected.
**Cons:** Not possible: unsupported in hybrid mode.

## Trade-off Analysis
Only Option A satisfies both hybrid support and cloud-managed configuration. On-device prompts being visible is acceptable: they contain no secrets, and the valuable prompts (pack generation) sit in server templates.

## Consequences
- Easier: tuning prompts and swapping models during the hackathon and judging.
- Harder: versioning across two stores; a bad Remote Config publish can break features.
- Revisit: if hybrid mode gains template support.

## Action Items
1. [ ] Remote Config template with typed keys and JSON schema validation in CI
2. [ ] Deploy script from `prompts/`
3. [ ] Fall back to bundled defaults when a fetched value fails validation
