import { describe, expect, it } from "vitest";
import { offlineAnnouncement } from "./runtime";

describe("offlineAnnouncement", () => {
  it("claims on-device tutoring only when the model is ready on a computer", () => {
    expect(offlineAnnouncement(false, "ready")).toBe("You're offline. On-device tutoring still works.");
  });
  it("does not claim it on a phone or without a ready model", () => {
    for (const device of ["unsupported", "downloadable", "downloading", "checking"] as const) expect(offlineAnnouncement(false, device)).toMatch(/Reading, cards and multiple-choice practice/);
    expect(offlineAnnouncement(true, "ready")).toMatch(/Reading, cards/);
  });
});
