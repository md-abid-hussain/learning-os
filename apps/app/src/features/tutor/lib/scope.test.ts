import { describe, expect, it } from "vitest";
import { scopeSentence } from "./scope";

const choices = [{ id: "p1", kind: "unit" as const }, { id: "p2", kind: "unit" as const }, { id: "s1", kind: "source" as const }];
describe("what the tutor reads, in words", () => {
  it("counts units and sources apart, with the right word", () => {
    expect(scopeSentence(["p1", "p2"], choices)).toBe("2 units");
    expect(scopeSentence(["p1"], choices)).toBe("1 unit");
    expect(scopeSentence(["p1", "p2", "s1"], choices)).toBe("2 units and 1 source");
    expect(scopeSentence(["s1"], choices)).toBe("1 source");
    expect(scopeSentence([], choices)).toBe("");
  });
});
