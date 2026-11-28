import { RECORD_BODY_MAX, VisualEnvelopeSchema } from "@learning-os/schema";
import { z } from "zod";
import { db as deviceDb, LearningOsDB, personalDb, type NoteRow } from "./db";

/*
 * Personal notes and highlights on this device. Private to the person: they sync only to the person's own account
 * (`users/{uid}/records`, kind `note`, see sync/recordSync.ts), never to a workspace, and a guest's stay on this device.
 */

export const NOTE_TEXT_MAX = 20_000;
export const NOTE_QUOTE_MAX = 1_500;
const ID = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const TITLE = z.string().max(300);

/** A note as stored and as synced. Anything that does not match (another app version, a hand-edited record) is not stored. */
export const NoteRowSchema = z.strictObject({
  id: ID,
  source: z.enum(["explanation", "highlight", "typed"]),
  text: z.string().max(NOTE_TEXT_MAX),
  quote: z.string().min(1).max(NOTE_QUOTE_MAX).optional(),
  courseId: ID.optional(),
  courseTitle: TITLE.optional(),
  packId: ID.optional(),
  unitIndex: z.number().int().nonnegative().max(10_000).optional(),
  unitTitle: TITLE.optional(),
  conceptId: z.string().min(1).max(200).optional(),
  conceptTitle: TITLE.optional(),
  level: z.enum(["simple", "standard", "deep"]).optional(),
  ranOn: z.enum(["device", "cloud"]).optional(),
  visual: VisualEnvelopeSchema.optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

export type NewNote = Omit<NoteRow, "id" | "createdAt" | "updatedAt">;

export class NoteTooLongError extends Error {
  constructor() {
    super("This note is too long to save. Shorten it and try again.");
  }
}

function newNoteId(): string {
  return `n${crypto.randomUUID().replaceAll("-", "")}`.slice(0, 33);
}

/** Validate a row and check it fits one synced record; throws `NoteTooLongError` when it would not sync. */
function checked(row: NoteRow): NoteRow {
  const parsed = NoteRowSchema.safeParse(row);
  if (!parsed.success) {
    const tooLong = parsed.error.issues.some((i) => i.code === "too_big" || (i.path[0] === "visual" && i.code === "custom"));
    if (tooLong) throw new NoteTooLongError();
    throw new Error("That note could not be saved.");
  }
  if (JSON.stringify(parsed.data).length > RECORD_BODY_MAX.note) throw new NoteTooLongError();
  return parsed.data as NoteRow;
}

/** Drop empty optional fields, so a row and its synced copy are the same bytes. */
function compact(input: NewNote): NewNote {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) if (v !== undefined && v !== "") out[k] = v;
  out.text = input.text ?? "";
  return out as unknown as NewNote;
}

export async function saveNote(input: NewNote, database: LearningOsDB = personalDb, now = Date.now()): Promise<NoteRow> {
  const row = checked({ ...compact(input), id: newNoteId(), createdAt: now, updatedAt: now });
  await database.notes.put(row);
  return row;
}

/**
 * Save a note under a fixed id, once: a note that already has this id is left as it is (the person may have edited it).
 * For notes that arrive from elsewhere and may arrive twice, such as passages saved in the Chrome extension.
 * Resolves with true when it was added.
 */
export async function addNoteOnce(id: string, input: NewNote, database: LearningOsDB = personalDb, now = Date.now()): Promise<boolean> {
  const row = checked({ ...compact(input), id, createdAt: now, updatedAt: now });
  return database.transaction("rw", database.notes, async () => {
    if (await database.notes.get(id)) return false;
    await database.notes.add(row);
    return true;
  });
}

export async function editNote(id: string, text: string, database: LearningOsDB = personalDb, now = Date.now()): Promise<NoteRow | null> {
  const row = await database.notes.get(id);
  if (!row) return null;
  const next = checked({ ...row, text, updatedAt: Math.max(now, row.updatedAt + 1) });
  await database.notes.put(next);
  return next;
}

/** Remove a note and return it, so Undo can put it back. */
export async function removeNote(id: string, database: LearningOsDB = personalDb): Promise<NoteRow | null> {
  const row = await database.notes.get(id);
  if (!row) return null;
  await database.notes.delete(id);
  return row;
}

export async function restoreNote(row: NoteRow, database: LearningOsDB = personalDb): Promise<void> {
  await database.notes.put(row);
}

/**
 * Notes made while a group workspace was open were stored in that workspace's device database (they never synced). They belong to
 * the person: move them, once, into the personal database. A note already there with a newer `updatedAt` is kept; the workspace copy
 * is removed only after the personal database holds its notes. Safe to run on every start: with nothing to move it does nothing.
 */
export async function movePersonalNotes(from: LearningOsDB = deviceDb, to: LearningOsDB = personalDb): Promise<number> {
  if (from === to || from.name === to.name) return 0;
  const rows = await from.notes.toArray();
  if (rows.length === 0) return 0;
  const have = await to.notes.bulkGet(rows.map((r) => r.id));
  const chosen = rows.filter((r, i) => (have[i]?.updatedAt ?? -1) < r.updatedAt);
  if (chosen.length > 0) await to.notes.bulkPut(chosen);
  await from.notes.bulkDelete(rows.map((r) => r.id));
  return rows.length;
}

/** Move the notes of every group workspace on this device (not only the open one) into the personal database. Returns how many moved. */
export async function moveAllWorkspaceNotes(to: LearningOsDB = personalDb): Promise<number> {
  let moved = await movePersonalNotes(deviceDb, to);
  let names: string[] = [];
  try {
    names = ((await indexedDB.databases?.()) ?? []).map((d) => d.name ?? "").filter((n) => n.startsWith(`${to.name}-w-`) && !n.endsWith("-audio") && n !== deviceDb.name);
  } catch {
    // Not offered by this browser: only the open workspace is moved.
  }
  for (const name of names) {
    const from = new LearningOsDB(name);
    try {
      moved += await movePersonalNotes(from, to);
    } finally {
      from.close();
    }
  }
  return moved;
}

// ---------------------------------------------------------------- grouping and search (pure)

export interface NoteUnitGroup {
  key: string;
  title: string;
  unitIndex: number;
  notes: NoteRow[];
}
export interface NoteCourseGroup {
  key: string;
  title: string;
  units: NoteUnitGroup[];
  count: number;
}

const fold = (s: string) => s.toLocaleLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");

/** Whether a note matches every word of the search, in its text, the highlighted passage or its titles. */
export function noteMatches(note: NoteRow, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = fold([note.text, note.quote, note.conceptTitle, note.unitTitle, note.courseTitle].filter(Boolean).join("\n"));
  return words.every((w) => hay.includes(w));
}

/**
 * Notes by course, then by unit: courses by their newest note, units in course order, notes newest first. A course's
 * current title (from this device) wins over the one copied in when the note was made. Notes with no unit sit last.
 */
export function groupNotes(notes: readonly NoteRow[], courseTitles: ReadonlyMap<string, string> = new Map(), query = ""): NoteCourseGroup[] {
  const courses = new Map<string, { group: NoteCourseGroup; newest: number; units: Map<string, NoteUnitGroup> }>();
  for (const note of notes) {
    if (!noteMatches(note, query)) continue;
    const courseKey = note.courseId ?? (note.packId ? `pack:${note.packId}` : "none");
    let course = courses.get(courseKey);
    if (!course) {
      const title = (note.courseId && courseTitles.get(note.courseId)) || note.courseTitle || (courseKey === "none" ? "Other notes" : note.unitTitle) || "Other notes";
      course = { group: { key: courseKey, title, units: [], count: 0 }, newest: 0, units: new Map() };
      courses.set(courseKey, course);
    }
    course.newest = Math.max(course.newest, note.updatedAt);
    course.group.count += 1;
    const unitKey = note.packId ?? "none";
    let unit = course.units.get(unitKey);
    if (!unit) {
      unit = { key: unitKey, title: note.packId ? (note.unitTitle ?? "Unit") : "General", unitIndex: note.packId ? (note.unitIndex ?? 9_999) : 10_000, notes: [] };
      course.units.set(unitKey, unit);
    }
    unit.notes.push(note);
  }
  const out = [...courses.values()];
  out.sort((a, b) => (a.group.key === "none" ? 1 : 0) - (b.group.key === "none" ? 1 : 0) || b.newest - a.newest);
  return out.map(({ group, units }) => ({
    ...group,
    units: [...units.values()]
      .sort((a, b) => a.unitIndex - b.unitIndex || a.title.localeCompare(b.title))
      .map((u) => ({ ...u, notes: u.notes.slice().sort((a, b) => b.createdAt - a.createdAt) })),
  }));
}
