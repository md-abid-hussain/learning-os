import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { event, stateFrom } from "./testing";
import { buildWeek, applyProposal } from "./week";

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

  it("keeps the dates when a cloud proposal changes the topics", () => {
    const days = buildWeek([input()], SUNDAY, { restSundays: false, minutes: 25 });
    const next = applyProposal(days, days.map(() => ({ tags: ["Variables"], rest: false })));
    expect(next.map((day) => day.label)).toEqual(days.map((day) => day.label));
    expect(next[0]!.tags.map((tag) => tag.label)).toEqual(["Variables"]);
  });
});
