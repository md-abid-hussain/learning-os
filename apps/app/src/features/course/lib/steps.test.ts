import { describe, expect, it } from "vitest";
import { buildSteps } from "./steps";

describe("buildSteps", () => {
  it("names the five steps and marks done, current and waiting from the job's label", () => {
    const steps = buildSteps("3 of 7 sections");
    expect(steps.map((s) => [s.id, s.state])).toEqual([
      ["brief", "done"],
      ["outline", "done"],
      ["sections", "current"],
      ["diagrams", "todo"],
      ["saving", "todo"],
    ]);
    expect(steps[2]!.detail).toBe("3 of 7");
  });
  it.each([
    ["writing the study brief", 0],
    ["planning the unit", 1],
    ["writing sections", 2],
    ["drawing diagrams", 3],
    ["saving", 4],
  ])("puts %s at step %i", (label, at) => {
    expect(buildSteps(label).findIndex((s) => s.state === "current")).toBe(at);
  });
  it("shows no steps for a label it does not know, or none", () => {
    expect(buildSteps("something else")).toEqual([]);
    expect(buildSteps(undefined)).toEqual([]);
    expect(buildSteps("")).toEqual([]);
  });
});
