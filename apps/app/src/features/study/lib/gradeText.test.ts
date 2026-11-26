import { describe, expect, it } from "vitest";
import { restatesCriterion } from "./gradeText";

describe("restatesCriterion", () => {
  const description = "States that the variable $a$ is replaced (substituted) with $6$ to give $3 \times 6 - 4$.";
  it("is true when the reason repeats the criterion, whatever the case, spacing or ending", () => {
    expect(restatesCriterion(description, description)).toBe(true);
    expect(restatesCriterion("states that the variable $a$ is replaced (substituted) with $6$ to give $3 \times 6 - 4$", description)).toBe(true);
    expect(restatesCriterion(description + " They also say more.", description)).toBe(true);
    expect(restatesCriterion("States that the variable", description)).toBe(true);
  });
  it("is false for a reason that adds something, or when either side is empty", () => {
    expect(restatesCriterion("You wrote 6 for a but never showed the product.", description)).toBe(false);
    expect(restatesCriterion("", description)).toBe(false);
    expect(restatesCriterion("Not there.", "")).toBe(false);
  });
});
