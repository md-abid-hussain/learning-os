import { describe, expect, it } from "vitest";
import { courseOfPath } from "./Rail";

describe("courseOfPath", () => {
  it("names the one course a page belongs to", () => {
    expect(courseOfPath("/course/qa")).toBe("qa");
    expect(courseOfPath("/course/qa/tutor")).toBe("qa");
    expect(courseOfPath("/course/qa-2/unit/1")).toBe("qa-2");
    expect(courseOfPath("/course/a%20b")).toBe("a b");
  });
  it("is null off a course page and on New course", () => {
    expect(courseOfPath("/")).toBeNull();
    expect(courseOfPath("/course/new")).toBeNull();
    expect(courseOfPath("/study/course/qa")).toBeNull();
  });
});
