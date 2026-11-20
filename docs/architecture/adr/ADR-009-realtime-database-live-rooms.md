# ADR-009: Realtime Database for presence and the live group quiz

**Status:** Proposed
**Date:** 2026-11-20
**Deciders:** Project owner

## Context
The live group quiz and "who is in the room" need many small updates per second, plus automatic clean-up when someone closes the tab. Firestore is the durable store for everything else. The project stays on the Spark plan, where Realtime Database allows 100 simultaneous connections.

## Decision
Use Realtime Database only for short-lived room state: room meta, presence and per-question answers. Clients connect on entering a room and disconnect on leaving. Each room is capped at 40 participants, because the 100 connections are shared by every room in the project. Final results are written to Firestore as ordinary study events, and the room is deleted.

## Options Considered

### Option A: Realtime Database for room state
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium: a second database, its own rules file and tests |
| Cost | Free within Spark limits |
| Scalability | 100 simultaneous connections on Spark; 200,000 per database on Blaze |
| Team familiarity | Medium |

**Pros:** Built-in presence through `onDisconnect`; low latency for small frequent writes; no Firestore read/write quota consumed by a busy quiz.
**Cons:** Two data stores to secure; connection cap on the free plan.

### Option B: Firestore listeners for everything
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low: one store |
| Cost | Each answer and presence heartbeat counts against 20K writes and 50K reads per day |
| Scalability | A 40-person quiz with 20 questions uses about 800 answer writes, and many more listener reads |
| Team familiarity | High |

**Pros:** One security model.
**Cons:** No native presence (needs heartbeats); a few live quizzes a day could use up the free quota that study sync depends on.

### Option C: No live features
| Dimension | Assessment |
|-----------|------------|
| Complexity | None |
| Cost | None |
| Scalability | n/a |
| Team familiarity | n/a |

**Pros:** Less to build.
**Cons:** Drops the group feature that makes a class workspace feel live.

## Trade-off Analysis
Presence and rapid answers are what Realtime Database is designed for, and using it protects Firestore's daily quota for study data. The 100-connection cap is acceptable for a demo and small classes, and idle users don't count against it because clients connect only inside a room.

## Consequences
- Easier: presence, live leaderboards, host-driven question flow.
- Harder: a second rules file to write and test; room clean-up if the host disconnects.
- Revisit: on Blaze, or if rooms need more than about 80 participants at once on the free plan.

## Action Items
1. [ ] `database.rules.json` with emulator tests (host-only meta, own presence and answers, one answer per question)
2. [ ] Room service with `goOnline`/`goOffline` around the room lifecycle
3. [ ] Stale-room clean-up when the host's presence disappears
