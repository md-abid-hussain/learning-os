# ADR-004: Event-sourced, local-first learner state

**Status:** Proposed
**Date:** 2026-11-19
**Deciders:** Project owner

## Context
Learners study offline on more than one device. Progress (mastery, flashcard schedules) must sync without one device overwriting another, and teachers need a summary per learner. There is no server to merge state.

## Decision
Record every interaction as an immutable study event. Buffer events locally, flush one Firestore document per session, and derive mastery and schedules by deterministic replay ordered by `(timestamp, deviceId, eventId)`. Keep a rebuildable snapshot per pack with an event watermark, and a separate teacher-visible summary document.

## Options Considered

### Option A: Append-only event log with derived state
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Cost | ~3–6 writes per learner per day |
| Scalability | Good; snapshots bound replay cost |
| Team familiarity | Medium |

**Pros:** Lossless merge across devices; full history for analytics and the Hybrid Lab; algorithm changes can be replayed.
**Cons:** Replay logic and snapshots to build; clock skew affects ordering slightly.

### Option B: Mutable state document, last write wins
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | Low |
| Scalability | Fine |
| Team familiarity | High |

**Pros:** Simple.
**Cons:** Two offline devices lose each other's work.

### Option C: CRDT library (Yjs or Automerge)
| Dimension | Assessment |
|-----------|------------|
| Complexity | High |
| Cost | Larger documents |
| Scalability | Good |
| Team familiarity | Low |

**Pros:** General conflict-free merging.
**Cons:** Overkill for append-mostly data; binary state hard to query for teachers.

## Trade-off Analysis
Study data is naturally a log, so Option A gets conflict-free merging without a CRDT library. Clock skew only reorders events seconds apart, which doesn't change mastery in practice.

## Consequences
- Easier: multi-device sync, analytics, re-computing with a better algorithm.
- Harder: snapshot/watermark handling; event schema must be versioned.
- Revisit: compaction of old sessions after a year of data.

## Amendment: taking an event back (MD-428)
The log stays append-only. A learner can take back an automatic mark or a card with a compensating `voided` event whose `voids` field is the id of the event it cancels. Replay leaves the target out (`withoutVoided`, a pass over the whole log, so order and device clocks do not matter); voiding twice is the same as once; a void of a void, or of an id that is not in the log, does nothing. A folded void is bookkeeping only. A void cannot be peeled off an already-folded state, so the incremental paths (`applyEvent`, `restore` of a snapshot) refuse it and the caller rebuilds from the log. A void is stamped later than its target (`recordEvent` `notBefore`), which is what keeps a snapshot that already folded the void from folding a late-arriving target. A client that predates the type treats it as an invalid event and does not take the target back until it is updated and re-reads the log.

## Action Items
1. [ ] Event schema v1 in `packages/pack-schema`
2. [ ] Pure reducer `apply(state, event)` and `replay(events)` in `packages/learner-model`, with property tests for order-independence of merges
3. [ ] Outbox flush with idempotent session IDs
