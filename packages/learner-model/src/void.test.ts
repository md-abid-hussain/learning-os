import fc from "fast-check";
import { StudyEventSchema, type StudyEvent } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { MemoryEventStore, MemorySnapshotStore } from "./memory";
import { restore, snapshot, StaleSnapshotError } from "./snapshot";
import { summarise } from "./summary";
import { OutOfOrderEventError, applyEvent, emptyState, replay, withoutVoided } from "./state";
import { applyLocalEvent, loadPackState, recordEvent } from "./sync";
import { backends } from "./backends";
import { MemorySyncTransport } from "./memory";
import { syncOnce, type SyncDeps } from "./sync";
import { DAY, T0, answer, ev, eventsArb, shuffled } from "./test-utils";
import type { PackState } from "./types";

/** What a learner can see: mastery, cards and day activity. The bookkeeping (event count, watermark) legitimately differs. */
const derived = (s: PackState) => ({ concepts: s.concepts, cards: s.cards, days: s.days });

const voidOf = (target: StudyEvent, extra: Partial<StudyEvent> = {}): StudyEvent =>
  ev({ type: "voided", voids: target.id, ts: target.ts + 1, conceptId: target.conceptId, packId: target.packId, ...extra });

const eventsAndPick = fc.tuple(eventsArb({ max: 30 }), fc.nat(1000)).filter(([events]) => events.length > 0);

describe("voiding an event", () => {
  it("is the same as replaying without it, for any log and any target (property)", () => {
    fc.assert(
      fc.property(eventsAndPick, ([events, pick]) => {
        const target = events[pick % events.length]!;
        const withVoid = replay([...events, voidOf(target, { id: "void-1" })], { packId: "pack1" });
        const without = replay(events.filter((e) => e.id !== target.id), { packId: "pack1" });
        expect(derived(withVoid)).toEqual(derived(without));
      }),
      { numRuns: 200 },
    );
  });

  it("is idempotent: voiding twice, from two devices, equals voiding once (property)", () => {
    fc.assert(
      fc.property(eventsAndPick, ([events, pick]) => {
        const target = events[pick % events.length]!;
        const once = replay([...events, voidOf(target, { id: "void-1" })], { packId: "pack1" });
        const twice = replay([...events, voidOf(target, { id: "void-1" }), voidOf(target, { id: "void-2", deviceId: "dev-b", ts: target.ts + 5 })], { packId: "pack1" });
        expect(derived(twice)).toEqual(derived(once));
      }),
      { numRuns: 200 },
    );
  });

  it("converges whatever order the events arrive in (property)", () => {
    fc.assert(
      fc.property(eventsAndPick, fc.array(fc.nat(100), { maxLength: 20 }), ([events, pick], swaps) => {
        const log = [...events, voidOf(events[pick % events.length]!, { id: "void-1" })];
        expect(replay(shuffled(log, swaps), { packId: "pack1" })).toEqual(replay(log, { packId: "pack1" }));
      }),
      { numRuns: 150 },
    );
  });

  it("is rejected when the void sorts at or before its target (another device's clock): the target stays", () => {
    const x = answer("incorrect", { ts: T0 + DAY, questionId: "q1" });
    const early = ev({ type: "voided", voids: x.id, ts: T0, id: "void-early" });
    expect(derived(replay([x, early], { packId: "pack1" }))).toEqual(derived(replay([x], { packId: "pack1" })));
    const same = ev({ type: "voided", voids: x.id, ts: T0 + DAY, deviceId: "a", id: "void-same" });
    expect(withoutVoided([{ ...x, deviceId: "z" }, same])).toHaveLength(2);
  });

  it("takes effect when it sorts after its target, wherever it sits in the list", () => {
    const x = answer("incorrect", { ts: T0, questionId: "q1" });
    const late = ev({ type: "voided", voids: x.id, ts: T0 + 1, id: "void-late" });
    expect(derived(replay([late, x], { packId: "pack1" }))).toEqual(derived(replay([], { packId: "pack1" })));
  });

  it("removes the card a missed answer made, and leaves other answers and cards alone", () => {
    const miss = answer("incorrect", { questionId: "q1", ts: T0 });
    const other = answer("incorrect", { questionId: "q2", ts: T0 + 1000, conceptId: "c2" });
    const state = replay([miss, other, voidOf(miss)], { packId: "pack1" });
    expect(Object.keys(state.cards)).toEqual(["q2"]);
    expect(state.concepts.c1?.evidence.attempts ?? 0).toBe(0);
    expect(state.concepts.c2?.evidence.incorrect).toBe(1);
  });

  it("ignores a void of an unknown event, and a void of a void", () => {
    const x = answer("incorrect", { questionId: "q1" });
    const base = replay([x], { packId: "pack1" });
    expect(derived(replay([x, ev({ type: "voided", voids: "no-such-event", ts: T0 + 5 })], { packId: "pack1" }))).toEqual(derived(base));
    const v1 = voidOf(x, { id: "v1" });
    const v2 = ev({ type: "voided", voids: "v1", ts: T0 + 9, id: "v2" });
    // v2 is ignored, so v1 still takes x back.
    expect(derived(replay([x, v1, v2], { packId: "pack1" }))).toEqual(derived(replay([], { packId: "pack1" })));
    expect(withoutVoided([x, v1, v2]).map((e) => e.id)).toEqual(["v1", "v2"]);
  });

  it("is a bookkeeping-only event when folded: no concept, no day, and not counted as an interaction", () => {
    const x = answer("correct");
    const state = replay([x, voidOf(x, { conceptId: "c4" })], { packId: "pack1" });
    expect(state.concepts.c4).toBeUndefined();
    expect(state.eventCount).toBe(0);
    expect(summarise(state, T0 + DAY).counts.events).toBe(0);
  });

  it("keeps an event type from a newer app in the log as a no-op: no concept, no count", () => {
    const x = answer("correct");
    const future = ev({ type: "highlighted", conceptId: "c9", ts: T0 + 5, id: "future-1" });
    const state = replay([x, future], { packId: "pack1" });
    expect(state.concepts.c9).toBeUndefined();
    expect(state.eventCount).toBe(1);
    expect(state.recentIds).toContain("future-1");
    expect(StudyEventSchema.safeParse({ v: 1, id: "f", ts: 1, deviceId: "d", packId: "p", conceptId: "c", type: "highlighted" }).success).toBe(true);
  });
});

describe("a void in the incremental paths always rebuilds", () => {
  const x = answer("incorrect", { questionId: "q1", ts: T0 });

  it("applyEvent refuses it (the target is already folded in) and applyLocalEvent rebuilds from the log", async () => {
    const state = replay([x], { packId: "pack1" });
    const v = voidOf(x);
    expect(() => applyEvent(state, v)).toThrow(OutOfOrderEventError);
    const store = new MemoryEventStore();
    await store.append([x, v]);
    const rebuilt = await applyLocalEvent(store, state, v);
    expect(derived(rebuilt)).toEqual(derived(emptyState("pack1")));
    expect(Object.keys(rebuilt.cards)).toHaveLength(0);
  });

  it("a snapshot taken before the void is not extended with it", () => {
    const snap = snapshot(replay([x], { packId: "pack1" }));
    expect(() => restore(snap, [voidOf(x)])).toThrow(/voids/);
  });

  it("loadPackState returns the state without the target, and the next load keeps it so", async () => {
    const store = new MemoryEventStore();
    const snapshots = new MemorySnapshotStore();
    const deps = { store, snapshots };
    await store.append([x]);
    expect(Object.keys((await loadPackState(deps, "pack1")).cards)).toEqual(["q1"]);
    const clock = { now: () => T0 + 10 };
    const v = await recordEvent({ store, clock, deviceId: "dev-a" }, { packId: "pack1", conceptId: "c1", type: "voided", voids: x.id, notBefore: x.ts });
    expect(v.ts).toBeGreaterThan(x.ts);
    expect(Object.keys((await loadPackState(deps, "pack1")).cards)).toHaveLength(0);
    // A later answer extends the saved snapshot and the voided one stays out.
    await store.append([answer("correct", { ts: T0 + DAY, questionId: "q3", conceptId: "c2" })]);
    const later = await loadPackState(deps, "pack1");
    expect(Object.keys(later.cards)).toHaveLength(0);
    expect(later.concepts.c1?.evidence.attempts ?? 0).toBe(0);
    expect(later.concepts.c2?.evidence.correct).toBe(1);
    expect(derived(later)).toEqual(derived(replay(await store.readAll("pack1"), { packId: "pack1" })));
  });

  it("recordEvent stamps a void after the event it takes back, even when this clock is behind", async () => {
    const store = new MemoryEventStore();
    const farAhead = T0 + 10 * DAY;
    const v = await recordEvent({ store, clock: { now: () => T0 }, deviceId: "dev-a" }, { packId: "pack1", conceptId: "c1", type: "voided", voids: "x", notBefore: farAhead });
    expect(v.ts).toBe(farAhead + 1);
    expect(v.voids).toBe("x");
  });
});

describe("a void travels with sync", () => {
  it.each(backends.map((b) => [b.name, b] as const))("%s: a void written on one device removes the card on the other", async (_name, backend) => {
    const transport = new MemorySyncTransport();
    const device = (id: string) => {
      const { events, snapshots } = backend.create();
      const clock = { now: () => T0 };
      const deps: SyncDeps = { store: events, snapshots, transport, clock };
      let n = 0;
      return { events, deps, record: (input: Parameters<typeof recordEvent>[1]) => recordEvent({ store: events, clock, deviceId: id, newId: () => `${id}-${++n}` }, input), sync: () => syncOnce(deps, { force: true }) };
    };
    const a = device("dev-a");
    const b = device("dev-b");
    const miss = await a.record({ packId: "pack1", conceptId: "c1", questionId: "q1", type: "answered", outcome: "incorrect" });
    await a.sync();
    await b.sync();
    expect(Object.keys((await loadPackState(b.deps, "pack1")).cards)).toEqual(["q1"]);
    await b.record({ packId: "pack1", conceptId: "c1", type: "voided", voids: miss.id, notBefore: miss.ts });
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      const state = await loadPackState(d.deps, "pack1");
      expect(Object.keys(state.cards)).toHaveLength(0);
      expect(derived(state)).toEqual(derived(replay(await d.events.readAll("pack1"), { packId: "pack1" })));
    }
  });
});

describe("restore never silently differs from a rebuild (MD-433)", () => {
  it("either equals the full replay or asks for a rebuild, for any log, any void (even one that sorts early) and any split (property)", () => {
    fc.assert(
      fc.property(eventsAndPick, fc.nat(1000), fc.boolean(), ([events, pick], split, early) => {
        const target = events[pick % events.length]!;
        const v = early ? ev({ type: "voided", voids: target.id, ts: Math.max(0, target.ts - 1), conceptId: target.conceptId, packId: target.packId, id: "void-x" }) : voidOf(target, { id: "void-x" });
        const log = [...events, v].filter((e) => e.packId === events[0]!.packId);
        const ordered = [...log].sort((a, b) => a.ts - b.ts || (a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : a.id < b.id ? -1 : 1));
        const cut = split % (ordered.length + 1);
        // The snapshot saw the first `cut` events in order; the rest arrive later, in any order.
        const snap = snapshot(replay(ordered.slice(0, cut), { packId: events[0]!.packId }));
        const rest = shuffled(ordered.slice(cut), [split, pick, cut]);
        const full = replay(log, { packId: events[0]!.packId });
        try {
          expect(derived(restore(snap, rest))).toEqual(derived(full));
        } catch (error) {
          expect(error).toBeInstanceOf(StaleSnapshotError);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("does not fold in a target that arrives after a void that was in the snapshot", () => {
    const x = answer("incorrect", { ts: T0, questionId: "q1" });
    const v = voidOf(x);
    // The snapshot has the void but not its target yet.
    const snap = snapshot(replay([v], { packId: "pack1" }));
    expect(() => restore(snap, [x])).toThrow(StaleSnapshotError);
  });
});

describe("a pack with only voids or unknown events has no activity", () => {
  it("counts no events, so the progress screens show none", () => {
    const x = answer("correct");
    const onlyVoid = replay([x, voidOf(x)], { packId: "pack1" });
    expect(onlyVoid.eventCount).toBe(0);
    const onlyFuture = replay([ev({ type: "highlighted", ts: T0 })], { packId: "pack1" });
    expect(onlyFuture.eventCount).toBe(0);
  });
});

describe("card_removed (MD-433)", () => {
  const log = () => {
    const miss = answer("incorrect", { ts: T0, questionId: "q1" });
    const review = ev({ type: "card_reviewed", rating: 3, ts: T0 + 10, conceptId: miss.conceptId, packId: miss.packId, questionId: "q1" });
    const removed = ev({ type: "card_removed", ts: T0 + 20, conceptId: miss.conceptId, packId: miss.packId, questionId: "q1", id: "removed-1" });
    return { miss, review, removed };
  };

  it("drops the card and nothing else, in any arrival order (property)", () => {
    const { miss, review, removed } = log();
    const base = replay([miss, review], { packId: miss.packId });
    fc.assert(
      fc.property(fc.array(fc.nat(100), { minLength: 3, maxLength: 3 }), (swaps) => {
        const state = replay(shuffled([miss, review, removed], swaps), { packId: miss.packId });
        expect(state.cards).toEqual({});
        expect(state.concepts).toEqual(base.concepts);
        expect(state.days).toEqual(base.days);
        expect(state.eventCount).toBe(base.eventCount);
      }),
    );
  });

  it("a review or miss that sorts after the removal makes a new card, the same in replay and restore", () => {
    const { miss, review, removed } = log();
    const late = ev({ type: "answered", outcome: "incorrect", ts: T0 + 30, conceptId: miss.conceptId, packId: miss.packId, questionId: "q1", id: "late-miss" });
    const full = replay([miss, review, removed, late], { packId: miss.packId });
    expect(Object.keys(full.cards)).toEqual(["q1"]);
    const snap = snapshot(replay([miss, review, removed], { packId: miss.packId }));
    expect(derived(restore(snap, [late]))).toEqual(derived(full));
  });

  it("restore agrees with replay when the removal comes after the snapshot", () => {
    const { miss, review, removed } = log();
    const snap = snapshot(replay([miss, review], { packId: miss.packId }));
    expect(derived(restore(snap, [removed]))).toEqual(derived(replay([miss, review, removed], { packId: miss.packId })));
  });
});
