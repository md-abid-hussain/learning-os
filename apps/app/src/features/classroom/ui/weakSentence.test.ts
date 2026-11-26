import { describe, expect, it } from "vitest";
import { weakSentence } from "./InsightsPanel";

describe("weakSentence", () => {
  it("names one or two weak concepts", () => {
    expect(weakSentence(["Fractions"])).toBe("Fractions is weak: at least half of the learners who started are below Practising.");
    expect(weakSentence(["Fractions", "Ratios"])).toMatch(/^Fractions and Ratios are weak/);
  });
  it("counts more than two instead of listing them", () => {
    const s = weakSentence(["A", "B", "C", "D", "E"]);
    expect(s).toBe("5 concepts are weak: at least half of the learners who started are below Practising. They are marked in the table.");
    expect(s.length).toBeLessThan(140);
  });
});
