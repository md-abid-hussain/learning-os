import { LIMITS } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { answerExternal } from "./capture/inbox";
import { MAX_SAVED, addSaved, answerSaved, noteBody, type SavedPassage } from "./saved";

const p = (n: number, over: Partial<SavedPassage> = {}): SavedPassage => ({ id: `id${n}`, text: `text ${n}`, url: "https://x.test", title: "Page", savedAt: n, ...over });

describe("saved passages", () => {
  it("quotes the passage and links the source", () => {
    expect(noteBody({ text: "a  b", url: "https://x.test/p", title: "My [page]" })).toBe("> a b\n\nSource: [My page](https://x.test/p)");
    expect(noteBody({ text: "a", url: "", title: "" })).toBe("> a");
  });

  it("never exceeds the note limit", () => {
    expect(noteBody({ text: "x".repeat(LIMITS.noteBody * 2), url: "https://x.test", title: "" }).length).toBeLessThanOrEqual(LIMITS.noteBody);
  });

  it("puts the newest first, keeps one copy of a passage saved again (with its first id) and caps the list", () => {
    let list: SavedPassage[] = [];
    for (let i = 0; i < MAX_SAVED + 5; i++) list = addSaved(list, p(i));
    expect(list).toHaveLength(MAX_SAVED);
    expect(list[0]!.id).toBe(`id${MAX_SAVED + 4}`);
    const again = addSaved(list, p(999, { text: list[3]!.text }));
    expect(again).toHaveLength(MAX_SAVED);
    expect(again.filter((x) => x.text === list[3]!.text)).toHaveLength(1);
    expect(again[0]).toMatchObject({ id: list[3]!.id, savedAt: 999 });
  });

  it("a passage already in Notes and saved again is not offered again", () => {
    const handed = [p(1, { handedOffAt: 5 })];
    const again = addSaved(handed, p(2, { text: "text 1" }));
    expect(again[0]).toMatchObject({ id: "id1", handedOffAt: 5 });
    expect(answerSaved({ type: "saved.list" }, again, 9).reply).toEqual({ ok: true, saved: [] });
  });
});

describe("saved.list and saved.ack", () => {
  const list = [p(1), p(2, { handedOffAt: 3 })];
  it("lists only what the app has not taken, each with the note body", () => {
    const { reply } = answerSaved({ type: "saved.list" }, list, 10);
    expect(reply).toEqual({ ok: true, saved: [{ id: "id1", body: noteBody(list[0]!), url: "https://x.test", title: "Page", savedAt: 1 }] });
  });
  it("an ack marks it once; listed again, it is gone, and a second ack changes nothing", () => {
    const first = answerSaved({ type: "saved.ack", id: "id1" }, list, 10);
    expect(first.reply).toEqual({ ok: true });
    expect(first.list[0]!.handedOffAt).toBe(10);
    expect(answerSaved({ type: "saved.list" }, first.list, 11).reply).toEqual({ ok: true, saved: [] });
    expect(answerSaved({ type: "saved.ack", id: "id1" }, first.list, 12).list[0]!.handedOffAt).toBe(10);
  });
  it("refuses an unknown id, a bad message and the inbox's messages", () => {
    expect(answerSaved({ type: "saved.ack", id: "nope" }, list, 1).reply).toEqual({ ok: false, error: "not-found" });
    for (const bad of [null, "saved.list", { type: "saved.ack" }, { type: "saved.ack", id: "" }, { type: "inbox.list" }]) expect(answerSaved(bad, list, 1).reply).toEqual({ ok: false, error: "bad-request" });
  });
  it("the inbox does not answer saved messages", () => {
    expect(answerExternal({ type: "saved.list" }, [], 1).reply).toEqual({ ok: false, error: "bad-request" });
  });
});
