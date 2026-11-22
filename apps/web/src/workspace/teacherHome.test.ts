import { describe, expect, it } from "vitest";
import { busiestQueue } from "./teacherHome";

describe("busiestQueue", () => {
  it("picks the test with the most written answers still to confirm", () => {
    expect(busiestQueue([{ testId: "a", count: 1 }, { testId: "b", count: 4 }, { testId: "c", count: 0 }])).toEqual({ testId: "b", count: 4 });
    expect(busiestQueue([{ testId: "a", count: 0 }])).toBeNull();
  });
});
