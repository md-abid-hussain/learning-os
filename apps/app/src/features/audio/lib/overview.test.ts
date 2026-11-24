import { describe, expect, it } from "vitest";
import { overviewSource } from "./overview";
import { sourceTextOf } from "./script";

describe("overviewSource", () => {
  const pack = {
    title: "Processes",
    subject: "Operating Systems",
    concepts: [
      { id: "a", title: "Process", summary: "A running program.", keyPoints: ["Has an address space.", "Has state."] },
      { id: "b", title: "Thread", summary: "A unit of execution." },
    ],
  } as never;

  it("lists the concepts in order and states only what the pack says", () => {
    const text = sourceTextOf(overviewSource(pack), "standard");
    expect(text).toContain("1. Process: A running program.");
    expect(text.indexOf("Process")).toBeLessThan(text.indexOf("Thread: A unit of execution."));
    expect(text).toContain("Has an address space.");
  });
});
