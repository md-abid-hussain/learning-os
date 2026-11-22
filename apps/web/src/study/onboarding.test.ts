import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { isOnboardingStep, quickCheck } from "./onboarding";

describe("onboarding", () => {
  it("takes only multiple-choice questions, and at most eight", () => {
    const pack = PackSchema.parse(sample);
    const items = quickCheck([pack, pack]);
    expect(items.length).toBeLessThanOrEqual(8);
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.kind === "mcq" && item.options.includes(item.answer))).toBe(true);
    const withWritten = quickCheck([pack], 8, true);
    expect(withWritten.some((item) => item.kind === "written")).toBe(true);
    expect(isOnboardingStep("goal")).toBe(true);
    expect(isOnboardingStep("billing")).toBe(false);
  });
});
