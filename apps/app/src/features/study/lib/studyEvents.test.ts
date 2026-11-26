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
