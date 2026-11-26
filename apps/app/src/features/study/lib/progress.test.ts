import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "./fixtures/sample-math-8.json";
import { buildProgress, lastPractised } from "./progress";
import { event, stateFrom } from "./testing";

const pack = PackSchema.parse(sample);
const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
const input = (events = [] as Parameters<typeof stateFrom>[0]) => ({ pack, state: stateFrom(events) });

describe("buildProgress", () => {
  it("shows zeros and every concept Not started for a new learner", () => {
    const view = buildProgress([input()], NOW);
    expect(view.activity).toBe(false);
    expect(view.streak.current).toBe(0);
    expect(view.week).toEqual({ answered: 0, correctFirstTime: 0 });
    expect(view.packs[0]!.rows.every((r) => r.mastery.level === 0)).toBe(true);
    expect(view.packs[0]!.weak).toEqual([]);
  });

  it("counts this week's questions, a weak concept to work on, and cards due", () => {
    const events = [
      event({ type: "explained", conceptId: "variables-expressions", ts: NOW - 2 * DAY }),
      event({ type: "answered", conceptId: "one-step-equations", questionId: "q-one-add", outcome: "incorrect", ts: NOW - 3 * DAY }),
      event({ type: "answered", conceptId: "variables-expressions", questionId: "q-expr-evaluate", outcome: "correct", ts: NOW - 2 * DAY + 1000 }),
    ];
    const view = buildProgress([input(events)], NOW);
    expect(view.activity).toBe(true);
    expect(view.week.answered).toBe(2);
    expect(view.week.correctFirstTime).toBe(1);
    expect(view.cardsDue).toBeGreaterThanOrEqual(1);
    expect(view.packs[0]!.weak.map((w) => w.conceptId)).toContain("variables-expressions");
    expect(view.history).toHaveLength(7);
  });

  it("leaves out activity older than a week", () => {
    const old = event({ type: "answered", conceptId: "variables-expressions", questionId: "q-expr-evaluate", outcome: "correct", ts: NOW - 20 * DAY });
    expect(buildProgress([input([old])], NOW).week.answered).toBe(0);
  });
});

describe("lastPractised", () => {
  it("says Not yet, Today, Yesterday, days ago, then a date", () => {
    expect(lastPractised(null, NOW)).toBe("Not yet");
    expect(lastPractised(NOW - 1000, NOW)).toBe("Today");
    expect(lastPractised(NOW - DAY - 1000, NOW)).toBe("Yesterday");
    expect(lastPractised(NOW - 3 * DAY, NOW)).toBe("3 days ago");
    expect(lastPractised(NOW - 30 * DAY, NOW, "en-GB")).toMatch(/^\d{1,2} [A-Z][a-z]{2}$/);
    expect(lastPractised(NOW - 30 * DAY, NOW, "en-US")).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
    expect(lastPractised(NOW - 30 * DAY, NOW)).toMatch(/\d/); // the browser's own locale
  });
});
