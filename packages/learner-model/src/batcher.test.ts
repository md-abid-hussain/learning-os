import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { backends } from "./backends";
import { groupIntoSessions, prepareSessions, sessionIdFor } from "./batcher";
import { MIN, T0, answer, ev, eventsArb, shuffled } from "./test-utils";

const LATER = { now: T0 + 24 * 60 * MIN };
const run = (n: number, start = T0, step = 1000, extra = {}) =>
  Array.from({ length: n }, (_, i) => answer("correct", { id: `b${start}-${i}`, ts: start + i * step, ...extra }));

describe("groupIntoSessions", () => {
  it("puts events close together in one session", () => {
    const [session, ...rest] = groupIntoSessions(run(5));
    expect(rest).toEqual([]);
    expect(session).toMatchObject({ deviceId: "dev-a", startedAt: T0, endedAt: T0 + 4000 });
    expect(session?.events).toHaveLength(5);
  });

  it("starts a new session after a pause longer than 30 minutes, but not after exactly 30", () => {
    const sessions = groupIntoSessions([...run(2, T0), ...run(2, T0 + 32 * MIN), ...run(1, T0 + 70 * MIN)]);
    expect(sessions.map((s) => s.events.length)).toEqual([2, 2, 1]);
    const exact = groupIntoSessions([answer("correct", { id: "x1", ts: T0 }), answer("correct", { id: "x2", ts: T0 + 30 * MIN })]);
    expect(exact).toHaveLength(1);
  });

  it("never puts more than 300 events in one session", () => {
    const sessions = groupIntoSessions(run(650));
    expect(sessions.map((s) => s.events.length)).toEqual([300, 300, 50]);
    expect(new Set(sessions.map((s) => s.id)).size).toBe(3);
  });

  it("honours a smaller limit and rejects a nonsense one", () => {
    expect(groupIntoSessions(run(5), { maxEvents: 2 }).map((s) => s.events.length)).toEqual([2, 2, 1]);
    expect(groupIntoSessions(run(3), { idleGapMs: 500 }).map((s) => s.events.length)).toEqual([1, 1, 1]);
    expect(() => groupIntoSessions(run(1), { maxEvents: 0 })).toThrow(RangeError);
    expect(() => groupIntoSessions(run(1), { maxEvents: 1.5 })).toThrow(RangeError);
  });

  it("never mixes devices in one session", () => {
    const sessions = groupIntoSessions([...run(2, T0, 1000, { deviceId: "dev-a" }), ...run(2, T0 + 500, 1000, { deviceId: "dev-b" })]);
    expect(sessions.map((s) => [s.deviceId, s.events.length])).toEqual([
      ["dev-a", 2],
      ["dev-b", 2],
    ]);
  });

  it("returns nothing for no events", () => {
    expect(groupIntoSessions([])).toEqual([]);
  });

  it("derives a stable id from the device and the first event, safe for a document id", () => {
    const events = run(3);
    const a = groupIntoSessions(events);
    const b = groupIntoSessions([...events].reverse());
    expect(a[0]?.id).toBe(b[0]?.id);
    expect(a[0]?.id).toBe(sessionIdFor("dev-a", events[0]!.id));
    expect(sessionIdFor("dev/a", "e 1/2")).toBe("s_dev_a_e_1_2");
  });

  it("property: every event lands in exactly one session of at most 300, whatever the order", () => {
    fc.assert(
      fc.property(eventsArb({ max: 120 }), fc.array(fc.nat(500), { minLength: 1, maxLength: 5 }), fc.integer({ min: 1, max: 20 }), (events, swaps, max) => {
        const sessions = groupIntoSessions(shuffled(events, swaps), { maxEvents: max });
        const ids = sessions.flatMap((s) => s.events.map((e) => e.id)).sort();
        expect(ids).toEqual(events.map((e) => e.id).sort());
        for (const s of sessions) {
          expect(s.events.length).toBeLessThanOrEqual(max);
          expect(new Set(s.events.map((e) => e.deviceId)).size).toBe(1);
        }
        expect(sessions).toEqual(groupIntoSessions(events, { maxEvents: max }));
      }),
      { numRuns: 100 },
    );
  });
});

describe.each(backends)("prepareSessions: $name", (backend) => {
  it("seals unsent events into sessions", async () => {
    const { events } = backend.create();
    await events.append(run(4));
    const sessions = await prepareSessions(events, LATER);
    expect(sessions).toHaveLength(1);
    expect(await events.pendingSessions()).toEqual(sessions);
  });

  it("returns the same session id and payload on a retry, even after more events were recorded", async () => {
    const { events } = backend.create();
    await events.append(run(3));
    const first = await prepareSessions(events, LATER);
    await events.append(run(2, T0 + 10_000));
    const retry = await prepareSessions(events, LATER);
    expect(retry[0]).toEqual(first[0]);
    // the two new events form their own session instead of changing the sealed one
    expect(retry).toHaveLength(2);
    expect(retry[1]?.events).toHaveLength(2);
    expect(retry.flatMap((s) => s.events.map((e) => e.id)).sort()).toEqual(
      [...first[0]!.events, ...retry[1]!.events].map((e) => e.id).sort(),
    );
  });

  it("does not return a session again once it is marked sent", async () => {
    const { events } = backend.create();
    await events.append(run(3));
    const [session] = await prepareSessions(events, LATER);
    await events.markSessionSent(session!.id);
    expect(await prepareSessions(events, LATER)).toEqual([]);
    await events.append([ev({ type: "explained", ts: T0 + 20_000 })]);
    expect(await prepareSessions(events, LATER)).toHaveLength(1);
  });

  it("is a no-op when there is nothing to send", async () => {
    expect(await prepareSessions(backend.create().events, LATER)).toEqual([]);
  });

  it("splits a backlog of 700 events into sessions of at most 300", async () => {
    const { events } = backend.create();
    await events.append(run(700));
    const sessions = await prepareSessions(events, LATER);
    expect(sessions.map((s) => s.events.length)).toEqual([300, 300, 100]);
  });
});

describe.each(backends)("prepareSessions leaves the session in progress open: $name", (backend) => {
  const idle = 30 * MIN;

  it("does not seal the latest group while the learner is within the idle gap", async () => {
    const { events } = backend.create();
    await events.append(run(5));
    const last = T0 + 4000;
    expect(await prepareSessions(events, { now: last + 2 * MIN })).toEqual([]);
    expect(await events.pendingSessions()).toEqual([]);
    expect(await prepareSessions(events, { now: last + idle })).toEqual([]); // exactly at the gap: still open
    const sealed = await prepareSessions(events, { now: last + idle + 1 });
    expect(sealed).toHaveLength(1);
    expect(sealed[0]?.events).toHaveLength(5);
  });

  it("syncing every two minutes yields one session, not one per sync", async () => {
    const { events } = backend.create();
    const sessions = new Set<string>();
    for (let i = 0; i < 10; i += 1) {
      const ts = T0 + i * 2 * MIN;
      await events.append([answer("correct", { id: `slow${i}`, ts })]);
      for (const s of await prepareSessions(events, { now: ts })) sessions.add(s.id);
    }
    expect(sessions.size).toBe(0);
    const [final] = await prepareSessions(events, { now: T0 + 3 * 60 * MIN });
    expect(final?.events).toHaveLength(10);
  });

  it("seals a group that has reached the size limit even though the learner is still active", async () => {
    const { events } = backend.create();
    await events.append(run(300));
    const sessions = await prepareSessions(events, { now: T0 + 300 * 1000 });
    expect(sessions.map((s) => s.events.length)).toEqual([300]);
  });

  it("seals earlier finished groups but keeps the latest one open", async () => {
    const { events } = backend.create();
    await events.append([...run(3, T0), ...run(2, T0 + 2 * 60 * MIN)]);
    const sessions = await prepareSessions(events, { now: T0 + 2 * 60 * MIN + 5 * MIN });
    expect(sessions.map((s) => s.events.length)).toEqual([3]);
  });

  it("force seals the session in progress", async () => {
    const { events } = backend.create();
    await events.append(run(5));
    const sessions = await prepareSessions(events, { now: T0 + 1000, force: true });
    expect(sessions).toHaveLength(1);
    expect(await events.pendingSessions()).toHaveLength(1);
  });

  it("decides per device", async () => {
    const { events } = backend.create();
    // dev-a has been idle for an hour; dev-b was active eleven minutes ago
    await events.append([...run(2, T0, 1000, { deviceId: "dev-a" }), ...run(2, T0 + 50 * MIN, 1000, { deviceId: "dev-b" })]);
    const sessions = await prepareSessions(events, { now: T0 + 61 * MIN });
    expect(sessions.map((s) => s.deviceId)).toEqual(["dev-a"]);
  });
});
