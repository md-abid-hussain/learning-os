import { describe, expect, it } from "vitest";
import { compareEvents, mergeEvents } from "@learning-os/schema";
import { compareKeys, compareStrings, keyOf, mergeEventLists } from "./order";
import { RECENT_ID_WINDOW } from "./params";
import { streak } from "./plan";
import { OutOfOrderEventError, applyEvent, emptyState, replay, replayByPack } from "./state";
import { DAY, HOUR, MIN, T0, answer, ev } from "./test-utils";

describe("event order", () => {
  it("sorts by timestamp, then device id, then event id", () => {
    const a = ev({ type: "explained", ts: 5, deviceId: "b", id: "1" });
    const b = ev({ type: "explained", ts: 5, deviceId: "a", id: "9" });
    const c = ev({ type: "explained", ts: 5, deviceId: "a", id: "2" });
    const d = ev({ type: "explained", ts: 1, deviceId: "z", id: "0" });
    expect(mergeEventLists([a, b, c, d]).map((e) => e.id)).toEqual(["0", "2", "9", "1"]);
  });

  it("is exactly the schema order, including mixed-case and punctuated ids", () => {
    const events = ["e5", "E10", "e_2", "e-7", "Ae1", "a", "B"].map((id, i) =>
      ev({ type: "explained", id, ts: i % 2, deviceId: i % 3 === 0 ? "a" : "b" }),
    );
    expect(mergeEventLists(events).map((e) => e.id)).toEqual(mergeEvents(events).map((e) => e.id));
    expect(Math.sign(compareKeys(events[0]!, events[1]!))).toBe(Math.sign(compareEvents(events[0]!, events[1]!)));
  });

  it("compares strings by code unit, not by locale", () => {
    expect(compareStrings("B", "a")).toBe(-1);
    expect(compareStrings("a", "a")).toBe(0);
    expect(compareStrings("b", "a")).toBe(1);
  });

  it("drops duplicate ids", () => {
    const e = ev({ type: "explained" });
    expect(mergeEventLists([e, e], [e])).toHaveLength(1);
  });

  it("keyOf copies the order fields", () => {
    expect(keyOf(ev({ type: "explained", ts: 7, deviceId: "d", id: "i" }))).toEqual({ ts: 7, deviceId: "d", id: "i" });
  });
});

describe("applyEvent", () => {
  it("returns a new state and leaves the old one untouched", () => {
    const before = emptyState("pack1");
    const after = applyEvent(before, answer("correct"));
    expect(before.eventCount).toBe(0);
    expect(after.eventCount).toBe(1);
    expect(after.eventWatermark).toMatchObject({ ts: T0 });
  });

  it("ignores an event it has just applied (a re-delivery)", () => {
    const e = answer("correct");
    const once = applyEvent(emptyState("pack1"), e);
    expect(applyEvent(once, e)).toEqual(once);
  });

  it("rejects an event that sorts before the watermark and is not a known duplicate", () => {
    const state = applyEvent(emptyState("pack1"), answer("correct", { ts: T0 + 10 }));
    expect(() => applyEvent(state, answer("incorrect", { ts: T0 }))).toThrow(OutOfOrderEventError);
  });

  it("rejects an event for another pack", () => {
    expect(() => applyEvent(emptyState("pack1"), ev({ type: "explained", packId: "other" }))).toThrow(RangeError);
  });

  it("applying events one by one equals a replay", () => {
    const events = [
      ev({ type: "explained", ts: T0 }),
      answer("incorrect", { ts: T0 + MIN }),
      ev({ type: "hint_used", questionId: "q2", ts: T0 + 2 * MIN }),
      answer("correct", { ts: T0 + 3 * MIN, questionId: "q2" }),
    ];
    const stepwise = events.reduce(applyEvent, emptyState("pack1"));
    expect(stepwise).toEqual(replay(events, { packId: "pack1" }));
  });

  it("keeps only the most recent ids, up to the window", () => {
    const events = Array.from({ length: RECENT_ID_WINDOW + 25 }, (_, i) =>
      ev({ type: "explained", ts: T0 + i, id: `w${String(i).padStart(4, "0")}` }),
    );
    const state = replay(events, { packId: "pack1" });
    expect(state.recentIds).toHaveLength(RECENT_ID_WINDOW);
    expect(state.recentIds[0]).toBe("w0025");
    expect(state.eventCount).toBe(RECENT_ID_WINDOW + 25);
  });
});

describe("replay", () => {
  it("gives the same state for any input order and for duplicated events", () => {
    const events = [
      ev({ type: "explained", ts: T0 }),
      answer("incorrect", { ts: T0 + 1 }),
      answer("correct", { ts: T0 + 2, deviceId: "dev-b" }),
    ];
    const expected = replay(events, { packId: "pack1" });
    expect(replay([...events].reverse(), { packId: "pack1" })).toEqual(expected);
    expect(replay([...events, ...events], { packId: "pack1" })).toEqual(expected);
  });

  it("breaks timestamp ties by device id so every device agrees", () => {
    const a = answer("incorrect", { ts: T0, deviceId: "dev-a", id: "x1" });
    const b = answer("correct", { ts: T0, deviceId: "dev-b", id: "x2" });
    expect(replay([a, b], { packId: "pack1" })).toEqual(replay([b, a], { packId: "pack1" }));
    expect(replay([a, b], { packId: "pack1" }).eventWatermark?.deviceId).toBe("dev-b");
  });

  it("infers the pack from the events, and rejects mixed packs", () => {
    expect(replay([ev({ type: "explained", packId: "px" })]).packId).toBe("px");
    expect(() => replay([ev({ type: "explained", packId: "a" }), ev({ type: "explained", packId: "b" })])).toThrow(
      /several packs/,
    );
  });

  it("needs a pack id when there are no events", () => {
    expect(() => replay([])).toThrow(/packId/);
    expect(replay([], { packId: "empty" })).toEqual(emptyState("empty"));
  });

  it("ignores events of other packs when a pack id is given", () => {
    const state = replay([ev({ type: "explained", packId: "a" }), ev({ type: "explained", packId: "b" })], {
      packId: "a",
    });
    expect(state.eventCount).toBe(1);
  });

  it("replayByPack builds one state per pack, sorted by pack id", () => {
    const byPack = replayByPack([
      ev({ type: "explained", packId: "b" }),
      ev({ type: "explained", packId: "a" }),
      ev({ type: "explained", packId: "a" }),
    ]);
    expect(Object.keys(byPack)).toEqual(["a", "b"]);
    expect(byPack["a"]?.eventCount).toBe(2);
  });

  it("does not read the system clock: the same events replay identically at any real time", () => {
    const events = [answer("correct"), answer("incorrect", { ts: T0 + 5 })];
    expect(JSON.stringify(replay(events, { packId: "pack1" }))).toBe(JSON.stringify(replay(events, { packId: "pack1" })));
  });
});

describe("activity and streaks", () => {
  const day = (n: number, extra = {}) => ev({ type: "explained", ts: T0 + n * DAY, ...extra });

  it("counts events, answers, first-time-correct, hints, card reviews and study time per day", () => {
    const state = replay(
      [
        ev({ type: "hint_used", questionId: "q1", ts: T0, durationMs: 1000 }),
        answer("correct", { ts: T0 + 1, durationMs: 4000 }),
        answer("correct", { ts: T0 + 2 }),
        answer("incorrect", { ts: T0 + 3, questionId: "q2" }),
        answer("correct", { ts: T0 + 4, questionId: "q2" }),
        ev({ type: "card_reviewed", questionId: "q2", outcome: "correct", ts: T0 + 5 }),
      ],
      { packId: "pack1" },
    );
    const [only] = Object.values(state.days);
    expect(Object.keys(state.days)).toHaveLength(1);
    expect(only).toEqual({
      events: 6,
      answered: 4,
      correct: 3,
      firstTimeCorrect: 1,
      cardReviews: 1,
      hintsUsed: 1,
      durationMs: 5000,
    });
  });

  it("a question answered without a question id never counts as first time", () => {
    const state = replay([ev({ type: "answered", outcome: "correct" })], { packId: "pack1" });
    expect(Object.values(state.days)[0]?.firstTimeCorrect).toBe(0);
  });

  it("streak counts consecutive active days ending today", () => {
    const state = replay([day(0), day(1), day(2)], { packId: "pack1" });
    expect(streak(state, T0 + 2 * DAY + HOUR)).toEqual({ current: 3, longest: 3, activeToday: true });
  });

  it("a streak survives until the end of the next day, then resets", () => {
    const state = replay([day(0), day(1)], { packId: "pack1" });
    expect(streak(state, T0 + 2 * DAY)).toEqual({ current: 2, longest: 2, activeToday: false });
    expect(streak(state, T0 + 3 * DAY)).toEqual({ current: 0, longest: 2, activeToday: false });
  });

  it("tracks the longest streak separately from the current one", () => {
    const state = replay([day(0), day(1), day(2), day(3), day(10), day(11)], { packId: "pack1" });
    expect(streak(state, T0 + 11 * DAY)).toEqual({ current: 2, longest: 4, activeToday: true });
  });

  it("combines several packs into one streak", () => {
    const a = replay([day(0), day(1)], { packId: "pack1" });
    const b = replay([day(2, { packId: "pack2" })], { packId: "pack2" });
    expect(streak([a, b], T0 + 2 * DAY)).toEqual({ current: 3, longest: 3, activeToday: true });
  });

  it("is empty for a learner with no activity", () => {
    expect(streak([], T0)).toEqual({ current: 0, longest: 0, activeToday: false });
  });

  it("decides the calendar day by the configured time zone offset", () => {
    // 23:30 UTC and 00:30 UTC next day: two days in UTC, one night in India (UTC+5:30 puts both on the same side).
    const late = ev({ type: "explained", ts: Date.UTC(2026, 10, 20, 23, 30) });
    const early = ev({ type: "explained", ts: Date.UTC(2026, 10, 21, 0, 30) });
    expect(Object.keys(replay([late, early], { packId: "pack1" }).days)).toHaveLength(2);
    expect(Object.keys(replay([late, early], { packId: "pack1", tzOffsetMinutes: 330 }).days)).toHaveLength(1);
    expect(replay([late], { packId: "pack1", tzOffsetMinutes: 330 }).config.tzOffsetMinutes).toBe(330);
  });
});
