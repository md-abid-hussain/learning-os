import { LIMITS } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { MemoryNotesStore, fitNoteBody, newNote, passageNoteBody, researchNoteBody } from "./notes";

describe("notes on a pack", () => {
  it("lists a pack's notes newest first and keeps other packs and workspaces apart", async () => {
    const store = new MemoryNotesStore();
    await store.add(newNote({ workspaceId: "w1", packId: "p1", body: "old" }, 1, "a"));
    await store.add(newNote({ workspaceId: "w1", packId: "p1", body: "new" }, 2, "b"));
    await store.add(newNote({ workspaceId: "w1", packId: "p2", body: "other pack" }, 3, "c"));
    await store.add(newNote({ workspaceId: "w2", packId: "p1", body: "other workspace" }, 4, "d"));
    expect((await store.list("w1", "p1")).map((n) => n.body)).toEqual(["new", "old"]);
    await store.remove("b");
    expect((await store.list("w1", "p1")).map((n) => n.id)).toEqual(["a"]);
    expect((await store.listWorkspace("w1")).map((n) => n.body)).toEqual(["other pack", "old"]);
  });

  it("keeps a note inside the schema's size limit", () => {
    const body = fitNoteBody("x".repeat(LIMITS.noteBody + 500));
    expect(body.length).toBeLessThanOrEqual(LIMITS.noteBody);
    expect(body.endsWith("[cut]")).toBe(true);
    expect(fitNoteBody("short")).toBe("short");
  });

  it("writes a research note with the question, the answer, a numbered source list and the caution", () => {
    const body = researchNoteBody("What is venous return?", "Blood returning to the heart. [1]", [{ uri: "https://example.org/a", label: "Heart basics" }]);
    expect(body).toContain("**Research: What is venous return?**");
    expect(body).toContain("1. [Heart basics](https://example.org/a)");
    expect(body).toContain("Web sources can be wrong.");
  });

  it("writes a passage note with the quoted passage, the question and the answer", () => {
    expect(passageNoteBody("a  b\nc", "Why?", " Because. ")).toBe("> a b c\n\n**Why?**\n\nBecause.");
  });
});
