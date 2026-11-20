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
| Answer not graded yet (outcome `none`) | no change to the score |
| Flashcard review | counts like an answer, with no hint penalty |

Viewing a solution or a hint is never an answer by itself: it only reduces what the next answer to that question is worth. `confidence` on an event is the grader's confidence in its grade, not the learner's, so it does not change mastery. Time spent (`durationMs`) feeds study-time totals and does not change mastery either.

**Time decay.** The score is untouched for 3 days after the last graded attempt on the concept (an answer or a flashcard review), then halves every 30 days. Reading an explanation, taking a hint or viewing a solution does not restart the clock, so a concept cannot stay Secure by being read about; those events only update "last active". Decay is applied up to each attempt's own timestamp when replaying, and up to "now" when you read mastery (`masteryOf`, `summarise`), so the stored state never depends on the clock. A concept that was Mastered and is left alone for about 6 weeks shows as Practising again, which is the cue to review it.

All numbers are in [`src/params.ts`](src/params.ts). Changing one changes derived state: bump `MODEL_VERSION` there and old snapshots are rebuilt by replay.

## Flashcards (FSRS)

Cards are keyed by question id and scheduled with [`ts-fsrs`](https://github.com/open-spaced-repetition/ts-fsrs) with default parameters and **fuzz switched off**, so every device computes identical due dates.

- A card is created when a question is answered incorrectly or partially, or its solution is viewed ("a wrong answer creates a flashcard").
- A `card_reviewed` event reviews it. The rating is the button pressed (`rating`: 1 Again, 2 Hard, 3 Good, 4 Easy) when the event has one; otherwise it is derived from the outcome: incorrect is Again, partial is Hard, correct is Good. An event with neither is ignored. If only a rating is given, it also stands for the outcome (Again incorrect, Hard partial, Good or Easy correct) when mastery is updated.
- `dueCards(state, now)` returns cards due at or before `now`, most overdue first. `previewIntervals(card, now)` returns the due time after each button, for the labels on the Cards screen.

## API

Core (pure):

| Function | Purpose |
|---|---|
| `replay(events, { packId?, tzOffsetMinutes? })` | Full state of one pack from any list of events (any order, duplicates allowed). `replayByPack` does all packs. |
| `applyEvent(state, event)` | Apply one event to a state, returning a new state. Ignores a recently seen duplicate; throws `OutOfOrderEventError` for an older event, so rebuild with `replay`. |
| `applyLocalEvent(store, state, event)` | The UI's way to add a just-recorded event: `applyEvent`, but if the event sorts before the watermark (another device's clock runs ahead) it rebuilds from the local log instead of throwing. |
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
| `groupIntoSessions`, `prepareSessions(store, { now, force })` | One sync payload per study session of at most 300 events. Session ids are derived from the device and the first event, and a sealed session is re-sent unchanged on retry, so an upload can never be duplicated. The latest group of a device stays open (is not uploaded) while the learner has been idle for 30 minutes or less, so a sync every few minutes does not create a session document each time; pass `force` on page hide, sign-out and manual sync. |
| `SyncTransport` | `uploadSession`, `downloadSessions(cursor)`, `writeSummary`. `MemorySyncTransport` is the fake (the Firestore transport lives elsewhere). |
| `loadPackState`, `recordEvent`, `syncOnce` | Glue: load a pack using the snapshot; stamp and store an event (its timestamp is never earlier than one millisecond after this device's previous event, even if the clock is set back); run one upload, download and summary round. |

`syncOnce` validates every downloaded event with `StudyEventSchema` (invalid ones are skipped and counted in `invalidEvents`, unknown fields are stripped) and keeps a persistent set of packs whose teacher summary is owed. A pack leaves the set only after its summary was written, so a failed write is retried on the next sync. No summary is written in a round whose download failed, because it would be built from a log missing other devices' events. Every failure is reported in the result.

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
