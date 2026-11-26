import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { LearningOsDB, type NoteRow } from "./db";
import { editNote, groupNotes, noteMatches, NOTE_TEXT_MAX, NoteTooLongError, removeNote, restoreNote, saveNote } from "./notes";

let names: string[] = [];
const open = () => {
  const name = `notes-${Math.random().toString(36).slice(2)}`;
  names.push(name);
  return new LearningOsDB(name);
};
afterEach(async () => {
  await Promise.all(names.map((n) => new LearningOsDB(n).delete()));
  names = [];
});

const row = (over: Partial<NoteRow>): NoteRow => ({ id: "n1", source: "typed", text: "t", createdAt: 1, updatedAt: 1, ...over });

describe("notes on this device", () => {
  it("saves, edits, removes and puts back a note", async () => {
    const db = open();
    const note = await saveNote({ source: "explanation", text: "**Preload** is stretch", ranOn: "device", courseTitle: "" }, db, 10);
    expect(note).toMatchObject({ source: "explanation", ranOn: "device", createdAt: 10, updatedAt: 10 });
    expect(note).not.toHaveProperty("courseTitle");
    expect(note.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    const edited = await editNote(note.id, "changed", db, 5);
    expect(edited).toMatchObject({ text: "changed", updatedAt: 11 });
    const removed = await removeNote(note.id, db);
    expect(await db.notes.count()).toBe(0);
    await restoreNote(removed!, db);
    expect((await db.notes.get(note.id))?.text).toBe("changed");
    expect(await editNote("missing", "x", db)).toBeNull();
  });

  it("refuses a note too long to sync, and keeps nothing", async () => {
    const db = open();
    await expect(saveNote({ source: "typed", text: "x".repeat(NOTE_TEXT_MAX + 1) }, db)).rejects.toBeInstanceOf(NoteTooLongError);
    expect(await db.notes.count()).toBe(0);
  });
});

describe("grouping and search", () => {
  it("groups by course then unit, in unit order, newest note first; a course's current title wins", () => {
    const notes = [
      row({ id: "a", courseId: "c1", courseTitle: "Old", packId: "p2", unitIndex: 2, unitTitle: "Unit 2", createdAt: 3, updatedAt: 3 }),
      row({ id: "b", courseId: "c1", packId: "p1", unitIndex: 1, unitTitle: "Unit 1", createdAt: 1, updatedAt: 1 }),
      row({ id: "c", courseId: "c1", packId: "p1", unitIndex: 1, unitTitle: "Unit 1", createdAt: 2, updatedAt: 2 }),
      row({ id: "d", createdAt: 9, updatedAt: 9 }),
      row({ id: "e", courseId: "c2", courseTitle: "Biology", packId: "p9", unitIndex: 1, unitTitle: "Cells", createdAt: 4, updatedAt: 4 }),
    ];
    const groups = groupNotes(notes, new Map([["c1", "Physics"]]));
    expect(groups.map((g) => g.title)).toEqual(["Biology", "Physics", "Other notes"]);
    expect(groups[1]!.units.map((u) => u.title)).toEqual(["Unit 1", "Unit 2"]);
    expect(groups[1]!.units[0]!.notes.map((n) => n.id)).toEqual(["c", "b"]);
    expect(groups[1]!.count).toBe(3);
  });

  it("search matches every word in text, passage or titles, ignoring case and accents", () => {
    const n = row({ text: "Frank–Starling law", quote: "end-diastolic volume", conceptTitle: "Préload" });
    expect(noteMatches(n, "starling VOLUME")).toBe(true);
    expect(noteMatches(n, "preload")).toBe(true);
    expect(noteMatches(n, "starling heart")).toBe(false);
    expect(noteMatches(n, "  ")).toBe(true);
  });

  it("every note lands in exactly one group, whatever its links", () => {
    const arb = fc.array(
      fc.record({
        id: fc.uuid(),
        courseId: fc.option(fc.constantFrom("c1", "c2"), { nil: undefined }),
        packId: fc.option(fc.constantFrom("p1", "p2", "p3"), { nil: undefined }),
        unitIndex: fc.option(fc.nat(5), { nil: undefined }),
        createdAt: fc.nat(1000),
      }),
      { maxLength: 30 },
    );
    fc.assert(
      fc.property(arb, (rows) => {
        const notes = rows.map((r) => row({ ...r, updatedAt: r.createdAt }));
        const ids = groupNotes(notes).flatMap((g) => g.units.flatMap((u) => u.notes.map((x) => x.id)));
        expect(ids.sort()).toEqual(notes.map((x) => x.id).sort());
      }),
    );
  });
});

describe("notes made in a group workspace move to the personal database (MD-437)", () => {
  it("moves them once, keeps a newer personal copy, and removes the workspace copies", async () => {
    const { movePersonalNotes } = await import("./notes");
    const { LearningOsDB } = await import("./db");
    const ws = new LearningOsDB("t437-ws");
    const personal = new LearningOsDB("t437-personal");
    const note = (id: string, updatedAt: number, text: string) => ({ id, source: "typed" as const, text, createdAt: 1, updatedAt });
    await ws.notes.bulkPut([note("a", 5, "workspace a"), note("b", 5, "workspace b")]);
    await personal.notes.put(note("b", 9, "personal b, newer"));
    expect(await movePersonalNotes(ws, personal)).toBe(2);
    expect((await personal.notes.get("a"))?.text).toBe("workspace a");
    expect((await personal.notes.get("b"))?.text).toBe("personal b, newer");
    expect(await ws.notes.count()).toBe(0);
    // Nothing more to move: idempotent, and the same database is never "moved" onto itself.
    expect(await movePersonalNotes(ws, personal)).toBe(0);
    expect(await movePersonalNotes(personal, personal)).toBe(0);
    await ws.delete();
    await personal.delete();
  });

  it("saveNote writes to the personal database by default", async () => {
    const { saveNote } = await import("./notes");
    const { personalDb } = await import("./db");
    const row = await saveNote({ source: "typed", text: "mine" });
    expect((await personalDb.notes.get(row.id))?.text).toBe("mine");
    await personalDb.notes.delete(row.id);
  });
});

describe("every workspace's notes move, not only the open one (MD-437)", () => {
  it("sweeps all of this person's workspace databases", async () => {
    const { moveAllWorkspaceNotes } = await import("./notes");
    const { LearningOsDB } = await import("./db");
    const personal = new LearningOsDB("t437b");
    const w1 = new LearningOsDB("t437b-w-one");
    const w2 = new LearningOsDB("t437b-w-two");
    const other = new LearningOsDB("t437c-w-someone-else");
    const note = (id: string) => ({ id, source: "typed" as const, text: id, createdAt: 1, updatedAt: 1 });
    await w1.notes.put(note("n1"));
    await w2.notes.put(note("n2"));
    await other.notes.put(note("n3"));
    w1.close();
    w2.close();
    expect(await moveAllWorkspaceNotes(personal)).toBe(2);
    expect((await personal.notes.toArray()).map((n) => n.id).sort()).toEqual(["n1", "n2"]);
    expect(await other.notes.count()).toBe(1);
    await personal.delete();
    await other.delete();
    await new LearningOsDB("t437b-w-one").delete();
    await new LearningOsDB("t437b-w-two").delete();
  });
});
