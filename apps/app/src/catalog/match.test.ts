import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { catalogKey } from "@learning-os/schema";
import { matchTopic, titleSimilarity, titleWords } from "./match";

const parts = (title: string, level: "beginner" | "advanced" = "beginner") => ({ subject: "Software testing", title, level, language: "en" });
const index = new Map([
  [catalogKey(parts("Black box testing techniques")), "Black box testing techniques"],
  [catalogKey(parts("Unit testing")), "Unit testing"],
  [catalogKey(parts("Test automation", "advanced")), "Test automation"],
]);

describe("matching a syllabus topic to the catalog", () => {
  it("an exact key wins, whatever the spelling", () => {
    expect(matchTopic(parts("unit-Testing"), index)).toMatchObject({ key: catalogKey(parts("Unit testing")), exact: true });
  });

  it("a close title matches, with the catalog's title", () => {
    expect(matchTopic(parts("Black-box testing"), index)).toMatchObject({ title: "Black box testing techniques", exact: false });
    expect(matchTopic(parts("Introduction to unit testing"), index)).toMatchObject({ title: "Unit testing" });
  });

  it("one word more is still the topic, if the shorter title has two words", () => {
    const idx = new Map([[catalogKey(parts("Equivalence partitioning")), "Equivalence partitioning"]]);
    expect(matchTopic(parts("Equivalence partitioning techniques"), idx)).toMatchObject({ title: "Equivalence partitioning" });
    expect(matchTopic(parts("Unit testing frameworks"), new Map([[catalogKey(parts("Unit testing")), "Unit testing"]]))).toMatchObject({ title: "Unit testing" });
    expect(matchTopic(parts("Selenium WebDriver"), new Map([[catalogKey(parts("Selenium")), "Selenium"]]))).toBeNull();
  });

  it("a different topic, level or language does not", () => {
    expect(matchTopic(parts("Integration testing"), index)).toBeNull();
    expect(matchTopic(parts("Test automation"), index)).toBeNull();
    expect(matchTopic({ ...parts("Unit testing"), language: "hi" }, index)).toBeNull();
  });

  it("filler words and plurals do not count", () => {
    expect([...titleWords("An introduction to the basics of Processes")]).toEqual(["processe"]);
    expect(titleSimilarity("Queues", "queue")).toBe(1);
  });

  it("similarity is symmetric, between 0 and 1, and 1 for the same title (property)", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), fc.string({ maxLength: 60 }), (a, b) => {
        const s = titleSimilarity(a, b);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(1);
        expect(titleSimilarity(b, a)).toBeCloseTo(s);
        if (titleWords(a).size > 0) expect(titleSimilarity(a, a)).toBe(1);
      }),
    );
  });
});
