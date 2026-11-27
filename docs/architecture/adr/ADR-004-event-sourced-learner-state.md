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
The log stays append-only. A learner can take back an automatic mark or a card with a compensating `voided` event whose `voids` field is the id of the event it cancels. Replay leaves the target out (`withoutVoided`, a pass over the whole log); voiding twice is the same as once; a void of a void, or of an id that is not in the log, does nothing. A void counts only if it sorts after its target (`ts`, `deviceId`, `id`): one that sorts at or before its target is rejected as a no-op, so device clocks matter in that one respect. A folded void is bookkeeping only: it is not counted in `eventCount` (so the teacher summary's `counts.events` and the "has activity" checks count real interactions only), and `MODEL_VERSION` 3 makes older snapshots rebuild. A void cannot be peeled off an already-folded state, so the incremental paths (`applyEvent`, `restore` of a snapshot) refuse it and the caller rebuilds from the log. The sort rule is what keeps a snapshot that already folded the void from folding a late-arriving target: the target sorts before the void, so before the snapshot's watermark, and forces a rebuild. The app writes a void later than its target (`recordEvent` `notBefore`). An event type this version does not know (from a newer app) is kept in the log, uploaded again and folded as a no-op, instead of being dropped as invalid; the type must be a lowercase word (`^[a-z][a-z0-9_]{0,31}$`). An app that predates `voided` and drops it as invalid does not take the target back until it is updated and re-reads the log.

Remove card (MD-433) is not a void of the answers and reviews that made the card: that dropped their mastery and the day they counted for (a streak day). A `card_removed` event (`questionId`, `conceptId`) deletes only the card and its pending hints when folded; the answers, reviews and days stay. A later miss on the question makes a new card, and voiding the `card_removed` event brings the card back. It is a no-op bookkeeping event like a void (not counted, moves the watermark), so an older app that does not know it keeps the card until it updates. `MODEL_VERSION` is 4, so a snapshot an older tab wrote without folding the removal is rebuilt once rather than trusted. A review or miss that sorts after the removal (say from a device that had not seen it) makes a new card, the same in every path.

## Amendment: a session this version cannot read (MD-381)
Download used to stop at the first session document that failed validation (for example a newer `schemaVersion`), so one such document held back every later session and every teacher summary. Now `downloadSessions` sets the document aside and carries on: the cursor moves past it, later sessions download, the app tells the learner once per page load ("kept, and tried again after a day"), and the document stays untouched on the server. The set-aside list is kept on the device (`los.unreadable.<uid>`). After 24 hours the transport re-reads those documents by id (at most 20 per round); one that has become readable (the app was updated) is taken then, one that is gone is forgotten, and one still unreadable waits another 24 hours. Trade-off: the learner's history from the newer app can be missing from this device for up to a day after updating, and the cursor never goes back, so the by-id re-read is the only way back to a skipped document. A stop-at-first-error policy would have been simpler but lets one document block all sync for good, which was judged worse.


## Amendment: when a session is uploaded (dev-fixes)
An open session used to be sealed and uploaded only when the page was hidden or closed, on sign-out, on "Sync now" or by the five-minute round, and another device pulled on its own five-minute round, on focus or when it became visible. Together that could take about ten minutes with both tabs in the foreground. Now leaving a unit's study screens (for another unit or any other screen; moving between the unit's own screens does not count) asks the leader tab for a forced round, so the session in progress is sealed and uploaded then. The leader's two-minute gap between forced rounds still applies, so this adds at most one small session document per two minutes of active study. A live listener for new sessions was considered and not taken: it means continuous reads on the free tier and a different transport. The other device still pulls on its round, focus or visibility. A pull because the person came back (page visible or window focus, one gate per tab) is allowed at most once per 30 seconds; a pull that was not delivered (offline, no leader answered) gives its allowance back. The gate is per tab on purpose: only the leader reads, so alternating between two tabs costs at most two rounds per 30 seconds, and a shared gate would need cross-tab state to save one read. A forced round held back by the two-minute gap now runs no ordinary round meanwhile (it used to, so every page hide inside the gap was a read for nothing); the trailing forced round does the work when the gap ends, so switching tabs does not read on every switch (measured: about 4 read requests per switch before). A forced round asked for while offline (a unit left, the page hidden) is remembered and run, forced, when the network is back, so what was studied offline goes up on reconnect without a second hide. Downloaded events refresh the open screens of every tab (the leader relays the changed pack ids, at most 200, over the per-person channel).

## Action Items
1. [ ] Event schema v1 in `packages/pack-schema`
2. [ ] Pure reducer `apply(state, event)` and `replay(events)` in `packages/learner-model`, with property tests for order-independence of merges
3. [ ] Outbox flush with idempotent session IDs
