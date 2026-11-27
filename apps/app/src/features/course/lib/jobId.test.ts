import { EntityId } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { buildJobId } from "./jobId";

describe("buildJobId", () => {
  const longCourse = "c-western-art-1400-to-1890-survey-for-first-year-students";
  it("is a valid entity id however long the course and unit ids are", () => {
    const id = buildJobId(longCourse, "the-early-renaissance-in-italy-and-its-patrons-and-workshops-and-more", Date.now());
    expect(EntityId.safeParse(id).success).toBe(true);
    expect(id.length).toBeLessThanOrEqual(64);
  });
  it("is the same for the same unit, different for different units and for retries", () => {
    expect(buildJobId(longCourse, "u1")).toBe(buildJobId(longCourse, "u1"));
    expect(buildJobId(longCourse, "u1")).not.toBe(buildJobId(longCourse, "u2"));
    expect(buildJobId(longCourse, "u1", 1)).not.toBe(buildJobId(longCourse, "u1", 2));
    // Two units whose readable ids share a long prefix are still told apart.
    const prefix = "a-very-long-unit-id-that-goes-on-and-on-and-on-and-on-and-on";
    expect(buildJobId(longCourse, `${prefix}-1`)).not.toBe(buildJobId(longCourse, `${prefix}-2`));
  });
  it("keeps only characters an id allows", () => {
    expect(buildJobId("c é/ü", "u 1", 5)).toMatch(/^[A-Za-z0-9][A-Za-z0-9_-]+$/);
  });
});
