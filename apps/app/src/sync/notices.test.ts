import { describe, expect, it } from "vitest";
import { noticesFor } from "./notices";

const none = { replaced: [], held: 0, tooLarge: [], heldReplaced: [] };

describe("what a records round tells the person", () => {
  it("says nothing when nothing happened", () => expect(noticesFor(none, new Set())).toEqual([]));
  it("says a change from another device was replaced, one or many", () => {
    expect(noticesFor({ ...none, replaced: [{ kind: "course", ref: "c1" }] }, new Set())).toEqual(["Your edit to a course here replaced a change made on another device."]);
    expect(noticesFor({ ...none, replaced: [{ kind: "course", ref: "c1" }, { kind: "note", ref: "n1" }] }, new Set())[0]).toMatch(/replaced 2 changes/);
  });
  it("says edits were kept back for a newer app", () => expect(noticesFor({ ...none, held: 2 }, new Set())[0]).toMatch(/newer version of Learning OS/));
  it("says too-large work once per item, not every round", () => {
    const told = new Set<string>();
    expect(noticesFor({ ...none, tooLarge: [{ kind: "course", ref: "big" }] }, told)).toEqual(["A course is too large to sync. It stays on this device only."]);
    expect(noticesFor({ ...none, tooLarge: [{ kind: "course", ref: "big" }] }, told)).toEqual([]);
  });
  it("says edits kept for a newer app once per page load, and says when a readable version replaced held edits", () => {
    const told = new Set<string>();
    expect(noticesFor({ ...none, held: 2 }, told)).toHaveLength(1);
    expect(noticesFor({ ...none, held: 2 }, told)).toEqual([]);
    expect(noticesFor({ ...none, heldReplaced: [{ kind: "note", ref: "n1" }] }, told)).toEqual(["Your edit to a note was not sent: the newer version from another device replaced it here after the update."]);
    expect(noticesFor({ ...none, heldReplaced: [{ kind: "note", ref: "n1" }, { kind: "course", ref: "c" }] }, new Set())[0]).toMatch(/2 of your edits were not sent/);
  });
});
