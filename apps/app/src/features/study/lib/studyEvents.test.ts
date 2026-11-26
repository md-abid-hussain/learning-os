import { describe, expect, it, vi } from "vitest";
import { announceRemoteStudyEvents, announceStudyEvent, onStudyEvent } from "./studyEvents";

describe("study event announcements", () => {
  it("a screen hears about events another device wrote, as if from no one in this tab", () => {
    const heard = vi.fn();
    const off = onStudyEvent(heard);
    announceRemoteStudyEvents(["p1", "p2"]);
    expect(heard).toHaveBeenCalledWith("p1", null);
    expect(heard).toHaveBeenCalledWith("p2", null);
    off();
    announceStudyEvent("p3");
    expect(heard).toHaveBeenCalledTimes(2);
  });
});

describe("a long or repeated list of packs", () => {
  it("announces each pack once and at most 200, strings only", async () => {
    const { MAX_ANNOUNCED_PACKS, boundedPackIds } = await import("./studyEvents");
    expect(boundedPackIds(["a", "a", "b", "", 3, null])).toEqual(["a", "b"]);
    const many = Array.from({ length: 500 }, (_, i) => `p${i}`);
    expect(boundedPackIds(many)).toHaveLength(MAX_ANNOUNCED_PACKS);
    const heard = vi.fn();
    const off = onStudyEvent(heard);
    announceRemoteStudyEvents([...many, ...many]);
    off();
    expect(heard).toHaveBeenCalledTimes(MAX_ANNOUNCED_PACKS);
  });
});
