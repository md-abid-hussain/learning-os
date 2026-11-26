import { describe, expect, it } from "vitest";
import { leftStudyScreen } from "./useSyncOnStudyExit";

describe("leaving a study screen", () => {
  it("is leaving when the person goes from a unit's study screen to anywhere else", () => {
    expect(leftStudyScreen("/study/linear-equations-argon/practice", "/")).toBe(true);
    expect(leftStudyScreen("/study/linear-equations-argon/cards", "/study/other-unit/practice")).toBe(true);
    expect(leftStudyScreen("/study/linear-equations-argon", "/library")).toBe(true);
    expect(leftStudyScreen("/study/linear-equations-argon/learn/variables", "/study")).toBe(true);
  });
  it("is not leaving when nothing moved, or when the person was not on a unit's study screen", () => {
    expect(leftStudyScreen("/study/a/cards", "/study/a/cards")).toBe(false);
    expect(leftStudyScreen("/study/a/cards", "/study/a/practice")).toBe(false); // its own screens
    expect(leftStudyScreen("/study/a/practice", "/study/a")).toBe(false);
    expect(leftStudyScreen("/", "/study/a/cards")).toBe(false);
    expect(leftStudyScreen("/study", "/study/a")).toBe(false);
    expect(leftStudyScreen("/study/progress", "/")).toBe(false);
    expect(leftStudyScreen("/library", "/notes")).toBe(false);
  });
});
