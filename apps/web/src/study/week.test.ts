import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { event, stateFrom } from "./testing";
import { buildWeek, applyProposal, savedWeekKey } from "./week";

const pack = PackSchema.parse(sample);
const SUNDAY = new Date(2026, 10, 22, 9).getTime();
const input = () => ({
  workspaceId: "w",
  pack,
  state: stateFrom([event({ type: "explained", conceptId: "variables-expressions", ts: SUNDAY - 86_400_000 })]),
});

describe("buildWeek", () => {
  it("is seven days, and a Sunday is a rest day only when that setting is on", () => {
    expect(new Date(SUNDAY).getDay()).toBe(0);
    const resting = buildWeek([input()], SUNDAY, { restSundays: true, minutes: 25 });
    expect(resting).toHaveLength(7);
    expect(resting[0]).toMatchObject({ today: true, rest: true, tags: [] });
    expect(resting.filter((day) => day.rest)).toHaveLength(1);
    expect(resting[1]!.label).not.toContain("today");
    const working = buildWeek([input()], SUNDAY, { restSundays: false, minutes: 25 });
    expect(working[0]!.rest).toBe(false);
    expect(working[0]!.tags.length).toBeGreaterThan(0);
  });

  it("keys a saved week by person, workspace and the calendar day it starts", () => {
    const monday = new Date(2026, 10, 23, 9).getTime();
    const later = monday + 3 * 60 * 60 * 1000;
    expect(savedWeekKey("ada", "w1", monday)).toBe(savedWeekKey("ada", "w1", later));
    expect(savedWeekKey("ada", "w1", monday)).not.toBe(savedWeekKey("ada", "w2", monday));
    expect(savedWeekKey("ada", "w1", monday)).not.toBe(savedWeekKey("ada", "w1", monday + 86_400_000));
    expect(savedWeekKey("ada", "w1", monday)).not.toContain(":0");
  });

  it("keeps the dates when a cloud proposal changes the topics", () => {
    const days = buildWeek([input()], SUNDAY, { restSundays: false, minutes: 25 });
    const next = applyProposal(days, days.map(() => ({ tags: ["Variables"], rest: false })));
    expect(next.map((day) => day.label)).toEqual(days.map((day) => day.label));
    expect(next[0]!.tags.map((tag) => tag.label)).toEqual(["Variables"]);
  });

  it("keeps a rest day when a proposal would turn it into a work day", () => {
    const days = buildWeek([input()], SUNDAY, { restSundays: true, minutes: 25 });
    const next = applyProposal(days, days.map(() => ({ tags: ["Variables"], rest: false })));
    expect(next[0]).toEqual(days[0]);
    expect(next[0]).toMatchObject({ rest: true, minutes: 0, tags: [] });
    expect(next[1]!.rest).toBe(false);
    expect(next[1]!.tags.map((tag) => tag.label)).toEqual(["Variables"]);
  });
});
