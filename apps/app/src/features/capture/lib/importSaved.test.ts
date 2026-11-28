import { describe, expect, it } from "vitest";
import { LearningOsDB } from "@/data/db";
import { SavedItemSchema } from "./bridge";
import { importSaved, noteIdForSaved } from "./importSaved";

const item = (n: number) => SavedItemSchema.parse({ id: `0b5c${n}-uuid-${n}`, body: `> passage ${n}\n\nSource: [Page](https://x.test/${n})`, url: `https://x.test/${n}`, title: "Page", savedAt: n });

describe("saved passages into Notes", () => {
  it("adds each passage once as a Personal note with the extension's note body, and acks it", async () => {
    const db = new LearningOsDB("saved-pull-test");
    const acked: string[] = [];
    const ack = async (id: string) => void acked.push(id);
    expect(await importSaved([item(1), item(2)], db, ack, 100)).toBe(2);
    const notes = await db.notes.toArray();
    expect(notes.map((n) => n.text).sort()).toEqual([item(1).body, item(2).body]);
    expect(notes.map((n) => n.id).sort()).toEqual([noteIdForSaved(item(1).id), noteIdForSaved(item(2).id)].sort());
    expect(notes.every((n) => n.source === "typed")).toBe(true);
    expect(acked).toEqual([item(1).id, item(2).id]);
    // Pulled again (the ack was lost, or a second tab pulled too): nothing doubles, and it is acked again.
    expect(await importSaved([item(1), item(2)], db, ack, 200)).toBe(0);
    expect(await db.notes.count()).toBe(2);
    expect(acked).toHaveLength(4);
    await db.delete();
  });

  it("keeps the person's edit when the same passage arrives again", async () => {
    const db = new LearningOsDB("saved-edit-test");
    await importSaved([item(1)], db, async () => undefined, 1);
    const id = noteIdForSaved(item(1).id);
    await db.notes.update(id, { text: "my own words" });
    await importSaved([item(1)], db, async () => undefined, 2);
    expect((await db.notes.get(id))!.text).toBe("my own words");
    await db.delete();
  });

  it("two pulls at the same time add it once", async () => {
    const db = new LearningOsDB("saved-race-test");
    const results = await Promise.all([importSaved([item(3)], db, async () => undefined, 1), importSaved([item(3)], db, async () => undefined, 1)]);
    expect(results.reduce((a, b) => a + b, 0)).toBe(1);
    expect(await db.notes.count()).toBe(1);
    await db.delete();
  });

  it("one passage that cannot be stored does not stop the rest, and is not acked", async () => {
    const db = new LearningOsDB("saved-skip-test");
    const acked: string[] = [];
    // Within the reply's limit, but over one synced record once every quote is escaped.
    const heavy = { ...item(4), body: '"'.repeat(20_000) };
    expect(await importSaved([heavy, item(5)], db, async (id) => void acked.push(id), 1)).toBe(1);
    expect(acked).toEqual([item(5).id]);
    expect(await db.notes.count()).toBe(1);
    await db.delete();
  });

  it("gives note ids the note schema accepts, the same for the same passage", () => {
    expect(noteIdForSaved("0b5c-9e2a-4f")).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(noteIdForSaved("a-b")).toBe(noteIdForSaved("a-b"));
    expect(noteIdForSaved("x".repeat(80)).length).toBeLessThanOrEqual(64);
  });

  it("refuses a reply with a note body over the limit or no body", () => {
    expect(SavedItemSchema.safeParse({ ...item(1), body: "" }).success).toBe(false);
    expect(SavedItemSchema.safeParse({ ...item(1), body: "x".repeat(20_001) }).success).toBe(false);
  });
});
