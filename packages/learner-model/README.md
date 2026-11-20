# @learning-os/learner-model

The offline-first learner model. It turns a learner's study events into **mastery per concept**, a **flashcard review schedule** (FSRS) and the **inputs for the daily plan**, and it merges progress from several devices without losing anything.

Design: [system design §3.2](../../docs/architecture/system-design.md) and [ADR-004](../../docs/architecture/adr/ADR-004-event-sourced-learner-state.md).

## How it works

Every interaction is an immutable study event (`StudyEventSchema` in `@learning-os/schema`). Nothing is stored as "the current mastery". Mastery, card schedules, streaks and counts are **derived by replaying events** in one fixed order: timestamp, then device id, then event id. Two devices that studied offline and later exchange events replay the same list, so they reach exactly the same state.

```
events (outbox, any order, duplicates allowed)
   └─ replay() ─► PackState ─► summarise()  ► teacher summary
                      │  ├────► dueCards() / weakConcepts() / planInputs()
                      └─ snapshot() ─► restore(snapshot, newerEvents)
```

- The core (`replay`, `applyEvent`, `snapshot`, `restore`, `summarise`, planning) is **pure**: no I/O, and the current time is never read. Anything that depends on "now" takes it as an argument, and the sync helpers take an injected `Clock`.
- A snapshot carries an `eventWatermark` (the order key of the last event it includes) and a window of recent event ids. `restore(snapshot, newerEvents)` replays only the newer events and gives a result identical to a full replay. If a **late event** arrives (an older event from another device that sorts before the watermark), the snapshot cannot be extended and `StaleSnapshotError` is thrown; `loadPackState` then rebuilds from the full local log.
- Ordering uses plain code-unit comparison, not `localeCompare`, so devices with different locales still agree.

## Mastery: what a teacher can be told

Each concept has a **mastery score from 0 to 1** and a **level from 0 to 4**:

| Level | Name | Meaning |
|---|---|---|
| 0 | Not started | No study events for this concept. |
| 1 | Introduced | Seen (explained, or tried) but score below 0.35. |
| 2 | Practising | Score 0.35 or more. |
| 3 | Secure | Score 0.7 or more **and** at least 3 graded attempts. |
| 4 | Mastered | Score 0.9 or more **and** at least 5 graded attempts. |

(The level names are the design system's. "Concepts secure" counts levels 3 and 4.)

**The score** starts at 0 and moves toward the credit of each graded answer: `score = score + 0.35 × (credit − score)`. So recent answers matter most, one lucky answer cannot make a concept Secure, and a wrong answer after a strong run pulls the score down.

**Credit for one answer**

| What happened | Credit |
|---|---|
| Correct | 1 |
| Partially correct | 0.5 |
| Incorrect | 0 |
| Each hint used on that question before answering | takes off a quarter of the credit (three hints leave a quarter) |
| Full solution viewed on that question before answering | at most 0.25, whatever the answer |
| Correct, but confidence under 0.3 (a likely guess) | credit × 0.8 |
| Incorrect with confidence of 0.7 or more (a confident misconception) | the score moves 1.5 times as far down |
| Answer not graded yet (outcome `none`) | no change to the score |
| Flashcard review | counts like an answer, with no hint penalty |

Viewing a solution or a hint is never an answer by itself: it only reduces what the next answer to that question is worth. Time spent (`durationMs`) feeds study-time totals and does not change mastery.

**Time decay.** The score is untouched for 3 days after the last activity on the concept, then halves every 30 days. Decay is applied up to each event's own timestamp when replaying, and up to "now" when you read mastery (`masteryOf`, `summarise`), so the stored state never depends on the clock. A concept that was Mastered and is left alone for about 6 weeks shows as Practising again, which is the cue to review it.

All numbers are in [`src/params.ts`](src/params.ts). Changing one changes derived state: bump `MODEL_VERSION` there and old snapshots are rebuilt by replay.

## Flashcards (FSRS)

Cards are keyed by question id and scheduled with [`ts-fsrs`](https://github.com/open-spaced-repetition/ts-fsrs) with default parameters and **fuzz switched off**, so every device computes identical due dates.

- A card is created when a question is answered incorrectly or partially, or its solution is viewed ("a wrong answer creates a flashcard").
- A `card_reviewed` event reviews it. The event has no four-button rating, so the rating is derived: incorrect is Again, partial is Hard, correct is Good, and correct with confidence 0.85 or more is Easy. A review with outcome `none` is ignored.
- `dueCards(state, now)` returns cards due at or before `now`, most overdue first. `previewIntervals(card, now)` returns the due time after each button, for the labels on the Cards screen.

## API

Core (pure):

| Function | Purpose |
|---|---|
| `replay(events, { packId?, tzOffsetMinutes? })` | Full state of one pack from any list of events (any order, duplicates allowed). `replayByPack` does all packs. |
| `applyEvent(state, event)` | Apply one event to a state, returning a new state. Ignores a recently seen duplicate; throws `OutOfOrderEventError` for an older event, so rebuild with `replay`. |
| `snapshot(state)` / `restore(snapshot, newerEvents)` | Rebuildable copy with an `eventWatermark`; restore replays only newer events. |
| `summarise(state, now)` | Teacher-visible summary: mastery per concept, counts, last active. Numbers only: no answers, notes, question ids or free text. |
| `masteryOf`, `masteryByConcept(state, pack, now)` | Score, level, level name, retention and evidence per concept, with decay applied. |
| `dueCards(state, now)` | Flashcards due now. |
| `weakConcepts(state, pack, now)` | Started concepts below Secure, ordered so a concept never comes before a prerequisite it is waiting for. `readyNewConcepts` and `blockedConcepts` complete the picture. |
| `planInputs(state, pack, now, minutesAvailable)` | A ranked list of what to study next, each item with a `kind` (`cards`, `learn`, `practise`, `review`), suggested question ids, minutes, and a `reason` (a code, parameters and a plain default sentence). |
| `streak(stateOrStates, now)` | Current and longest streak, across one or several packs. |

`planInputs` only ranks and explains. Order: due flashcards, weak concepts (weakest first, prerequisites before dependants), secure concepts that have started to fade, then new concepts whose prerequisites are in place. The kind follows the design's one mastery-to-action rule (level 0–1 Learn, 2 Practise, 3–4 Review). Items fill the minutes available; the rest come back as `deferred`. The top item is always included.

Storage and sync (behind interfaces):

| Piece | Purpose |
|---|---|
| `EventStore` | Outbox and local log: append (idempotent on event id), read unsent, seal and mark a session sent. `MemoryEventStore` and, from `@learning-os/learner-model/dexie`, `DexieEventStore` (IndexedDB). |
| `SnapshotStore` | Snapshot per pack id. `MemorySnapshotStore`, `DexieSnapshotStore`. |
| `groupIntoSessions`, `prepareSessions` | One sync payload per study session of at most 300 events. Session ids are derived from the device and the first event, and a sealed session is replayed unchanged on retry, so an upload can never be duplicated. |
| `SyncTransport` | `uploadSession`, `downloadSessions(cursor)`, `writeSummary`. `MemorySyncTransport` is the fake (the Firestore transport lives elsewhere). |
| `loadPackState`, `recordEvent`, `syncOnce` | Glue: load a pack using the snapshot, stamp and store an event, and run one upload/download/summary round. |

The browser entry point is separate so that code which only needs the core does not pull in Dexie:

```ts
import { openDexieStorage } from "@learning-os/learner-model/dexie";
const { events, snapshots } = openDexieStorage(); // IndexedDB "learning-os-learner-model"
```

## Tests

```
pnpm --filter @learning-os/learner-model test        # unit and property tests
pnpm --filter @learning-os/learner-model coverage    # with the coverage thresholds
```

Property tests (`fast-check`) check that merging the same events in any arrival order, with duplicates, and across any split between two devices gives identical state, snapshot and summary, and that snapshot plus newer events equals a full replay. Storage tests run against both the in-memory store and IndexedDB (`fake-indexeddb`).
