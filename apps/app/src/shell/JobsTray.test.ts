import { describe, expect, it } from "vitest";
import { jobsSummary } from "./JobsTray";

describe("the Jobs header line", () => {
  it("counts running, waiting and paused jobs in short words", () => {
    expect(jobsSummary([{ state: "running" }, { state: "running" }, { state: "queued" }])).toBe("2 running, 1 waiting");
    expect(jobsSummary([{ state: "paused" }])).toBe("1 paused");
    expect(jobsSummary([])).toBe("Nothing running");
  });
});
