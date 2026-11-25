import { describe, expect, it } from "vitest";
import { oneRowPerUnit } from "./assignments";
import { memberLabel } from "./groups";

describe("oneRowPerUnit", () => {
  it("keeps the newest assignment of a unit and every id of it", () => {
    const rows = [{ id: "c", packId: "p1" }, { id: "b", packId: "p2" }, { id: "a", packId: "p1" }];
    expect(oneRowPerUnit(rows)).toEqual([{ id: "c", packId: "p1", ids: ["c", "a"] }, { id: "b", packId: "p2", ids: ["b"] }]);
  });
});

describe("memberLabel", () => {
  it("says Member when there is no name", () => {
    expect(memberLabel(undefined)).toBe("Member");
    expect(memberLabel("  ")).toBe("Member");
    expect(memberLabel(" Asha ")).toBe("Asha");
  });
});
