import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { mergeEventLists } from "./order";
import { MODEL_VERSION } from "./params";
import { StaleSnapshotError, canonical, restore, snapshot, type Snapshot } from "./snapshot";
import { emptyState, replay } from "./state";
import { summarise } from "./summary";
import { DAY, T0, answer, ev, eventsArb, shuffled } from "./test-utils";

const json = (value: unknown) => JSON.stringify(canonical(value));
const NOW = T0 + 60 * DAY;

describe("snapshot", () => {
  it("survives a JSON round trip unchanged", () => {
    const state = replay([answer("incorrect"), answer("correct", { ts: T0 + 5 })], { packId: "pack1" });
    const snap = snapshot(state);
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap);
    expect(snap).toMatchObject({ format: 1, modelVersion: MODEL_VERSION, packId: "pack1", eventCount: 2 });
    expect(snap.eventWatermark).toEqual(state.eventWatermark);
  });

  it("does not share memory with the state it was taken from", () => {
    const state = replay([answer("incorrect")], { packId: "pack1" });
    const snap = snapshot(state);
    state.concepts["c1"]!.score = 0.99;
    expect(snap.state.concepts["c1"]?.score).toBe(0);
  });

  it("has sorted keys, so equal states give identical JSON text", () => {
    expect(Object.keys(canonical({ b: 1, a: { d: 1, c: [{ z: 1, y: 2 }] } }))).toEqual(["a", "b"]);
    expect(JSON.stringify(canonical({ b: 1, a: { d: 1, c: [{ z: 1, y: 2 }] } }))).toBe(
      '{"a":{"c":[{"y":2,"z":1}],"d":1},"b":1}',
    );
    expect(canonical(null)).toBeNull();
    expect(canonical(3)).toBe(3);
  });
});

describe("restore", () => {
  const events = [
    ev({ type: "explained", ts: T0 }),
    answer("incorrect", { ts: T0 + 1000 }),
    answer("correct", { ts: T0 + 2000, questionId: "q2" }),
    ev({ type: "card_reviewed", questionId: "q1", outcome: "correct", ts: T0 + 3000 }),
    answer("correct", { ts: T0 + 4000, conceptId: "c2", questionId: "q3" }),
  ];

  it("snapshot plus newer events equals a full replay", () => {
    const head = replay(events.slice(0, 3), { packId: "pack1" });
    const restored = restore(snapshot(head), events.slice(3));
    expect(json(restored)).toBe(json(replay(events, { packId: "pack1" })));
  });

  it("restoring with no newer events returns the snapshot's state", () => {
    const state = replay(events, { packId: "pack1" });
    expect(restore(snapshot(state), [])).toEqual(state);
  });

  it("ignores events already in the snapshot (re-delivered duplicates)", () => {
    const head = replay(events.slice(0, 3), { packId: "pack1" });
    const restored = restore(snapshot(head), events);
    expect(json(restored)).toBe(json(replay(events, { packId: "pack1" })));
  });

  it("ignores newer events from other packs", () => {
    const head = replay(events.slice(0, 3), { packId: "pack1" });
    const restored = restore(snapshot(head), [ev({ type: "explained", packId: "other", ts: T0 + 9000 })]);
    expect(restored).toEqual(head);
  });

  it("works from an empty snapshot", () => {
    const restored = restore(snapshot(emptyState("pack1")), events);
    expect(json(restored)).toBe(json(replay(events, { packId: "pack1" })));
  });

  it("refuses an event that sorts before the watermark and is not a known duplicate", () => {
    const head = replay(events.slice(2), { packId: "pack1" });
    const late = events[1]!;
    expect(() => restore(snapshot(head), [late])).toThrow(StaleSnapshotError);
    try {
      restore(snapshot(head), [late]);
    } catch (error) {
      expect((error as StaleSnapshotError).reason).toBe("late-event");
    }
  });

  it("refuses a snapshot from another model version or format", () => {
    const snap = snapshot(replay(events, { packId: "pack1" }));
    const oldModel: Snapshot = { ...snap, modelVersion: MODEL_VERSION - 1 };
    const oldInner: Snapshot = { ...snap, state: { ...snap.state, modelVersion: MODEL_VERSION + 1 } };
    const oldFormat = { ...snap, format: 99 } as unknown as Snapshot;
    expect(() => restore(oldModel, [])).toThrow(/model-version/);
    expect(() => restore(oldInner, [])).toThrow(/model-version/);
    expect(() => restore(oldFormat, [])).toThrow(/format/);
  });

  it("refuses a snapshot built for a different time zone", () => {
    const snap = snapshot(replay(events, { packId: "pack1", tzOffsetMinutes: 330 }));
    expect(() => restore(snap, [], { tzOffsetMinutes: 0 })).toThrow(/config/);
    expect(restore(snap, [], { tzOffsetMinutes: 330 }).config.tzOffsetMinutes).toBe(330);
  });
});

describe("properties: devices converge regardless of arrival order", () => {
  const runs = { numRuns: 150 };

  it("merging in any order, with duplicates, gives identical state, snapshot and summary", () => {
    fc.assert(
      fc.property(
        eventsArb(),
        fc.array(fc.nat(1000), { minLength: 1, maxLength: 8 }),
        fc.array(fc.nat(1000), { minLength: 1, maxLength: 8 }),
        fc.nat(5),
        (events, swapsA, swapsB, dupes) => {
          const reference = replay(events, { packId: "pack1" });
          const arrival = shuffled([...events, ...events.slice(0, dupes)], swapsA);
          const other = shuffled([...events, ...events.slice(-dupes || events.length)], swapsB);
          for (const variant of [arrival, other]) {
            const state = replay(variant, { packId: "pack1" });
            expect(json(state)).toBe(json(reference));
            expect(json(snapshot(state))).toBe(json(snapshot(reference)));
            expect(json(summarise(state, NOW))).toBe(json(summarise(reference, NOW)));
          }
        },
      ),
      runs,
    );
  });

  it("two devices that merge each other's events in either direction agree", () => {
    fc.assert(
      fc.property(eventsArb(), fc.array(fc.boolean(), { minLength: 1, maxLength: 60 }), (events, split) => {
        const a = events.filter((_, i) => split[i % split.length]);
        const b = events.filter((_, i) => !split[i % split.length]);
        // each device also keeps a few of the other's events (a partial earlier sync)
        const aSees = mergeEventLists(a, b.slice(0, 2));
        const bSees = mergeEventLists(b, a.slice(0, 2));
        const onA = replay([...aSees, ...b], { packId: "pack1" });
        const onB = replay([...bSees, ...a], { packId: "pack1" });
        expect(json(onA)).toBe(json(onB));
        expect(json(onA)).toBe(json(replay(events, { packId: "pack1" })));
        expect(json(summarise(onA, NOW))).toBe(json(summarise(onB, NOW)));
      }),
      runs,
    );
  });

  it("any split of events between two devices, merged in either order, equals the full log", () => {
    fc.assert(
      fc.property(eventsArb(), (events) => {
        const a = events.filter((e) => e.deviceId !== "dev-b");
        const b = events.filter((e) => e.deviceId === "dev-b");
        expect(json(replay(mergeEventLists(a, b), { packId: "pack1" }))).toBe(
          json(replay(mergeEventLists(b, a), { packId: "pack1" })),
        );
      }),
      runs,
    );
  });

  it("snapshot plus the newer events equals a full replay, wherever the snapshot was taken", () => {
    fc.assert(
      fc.property(eventsArb({ max: 60 }), fc.nat(60), fc.nat(10), (events, cut, redeliver) => {
        const sorted = mergeEventLists(events);
        const at = cut % (sorted.length + 1);
        const head = replay(sorted.slice(0, at), { packId: "pack1" });
        const newer = [...sorted.slice(at), ...sorted.slice(Math.max(0, at - redeliver), at)];
        const restored = restore(JSON.parse(JSON.stringify(snapshot(head))), newer);
        expect(json(restored)).toBe(json(replay(sorted, { packId: "pack1" })));
      }),
      runs,
    );
  });

  it("snapshots of equal states have equal JSON text", () => {
    fc.assert(
      fc.property(eventsArb(), fc.array(fc.nat(1000), { minLength: 1, maxLength: 6 }), (events, swaps) => {
        const a = JSON.stringify(snapshot(replay(events, { packId: "pack1" })));
        const b = JSON.stringify(snapshot(replay(shuffled(events, swaps), { packId: "pack1" })));
        expect(a).toBe(b);
      }),
      runs,
    );
  });
});
