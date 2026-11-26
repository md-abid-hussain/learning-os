import { describe, expect, it } from "vitest";
import { NOTE_TEXT_MAX } from "@/data/notes";
import { fitExplanation, TRIMMED_NOTICE } from "./fit";

describe("fitting an explanation into a note", () => {
  it("leaves a short one alone", () => {
    expect(fitExplanation("Short.")).toEqual({ text: "Short.", trimmed: false });
  });

  it("trims a very long one at a paragraph, under the limit, with the notice", () => {
    const paragraph = "A sentence about preload. ".repeat(40).trim();
    const long = Array.from({ length: 60 }, () => paragraph).join("\n\n");
    expect(long.length).toBeGreaterThan(NOTE_TEXT_MAX);
    const out = fitExplanation(long);
    expect(out.trimmed).toBe(true);
    expect(out.text.length).toBeLessThanOrEqual(NOTE_TEXT_MAX);
    expect(out.text.endsWith(TRIMMED_NOTICE)).toBe(true);
    expect(out.text.slice(0, -TRIMMED_NOTICE.length - 2).endsWith("preload.")).toBe(true);
  });

  it("trims one with no breaks at all", () => {
    const out = fitExplanation("x".repeat(50_000));
    expect(out.text.length).toBeLessThanOrEqual(NOTE_TEXT_MAX);
    expect(out.trimmed).toBe(true);
  });
});
