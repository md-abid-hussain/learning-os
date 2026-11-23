import { LIMITS } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { MAX_SAVED, addSaved, noteBody, type SavedPassage } from "./saved";

const p = (n: number, over: Partial<SavedPassage> = {}): SavedPassage => ({ id: `id${n}`, text: `text ${n}`, url: "https://x.test", title: "Page", savedAt: n, ...over });

describe("saved passages", () => {
  it("quotes the passage and links the source", () => {
    expect(noteBody({ text: "a  b", url: "https://x.test/p", title: "My [page]" })).toBe("> a b\n\nSource: [My page](https://x.test/p)");
    expect(noteBody({ text: "a", url: "", title: "" })).toBe("> a");
  });

  it("never exceeds the note limit", () => {
    expect(noteBody({ text: "x".repeat(LIMITS.noteBody * 2), url: "https://x.test", title: "" }).length).toBeLessThanOrEqual(LIMITS.noteBody);
  });

  it("puts the newest first, drops a repeat of the same passage and caps the list", () => {
    let list: SavedPassage[] = [];
    for (let i = 0; i < MAX_SAVED + 5; i++) list = addSaved(list, p(i));
    expect(list).toHaveLength(MAX_SAVED);
    expect(list[0]!.id).toBe(`id${MAX_SAVED + 4}`);
    const again = addSaved(list, p(999, { text: list[3]!.text }));
    expect(again).toHaveLength(MAX_SAVED);
    expect(again.filter((x) => x.text === list[3]!.text)).toHaveLength(1);
    expect(again[0]!.id).toBe("id999");
  });
});
