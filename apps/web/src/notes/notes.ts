import Dexie, { type Table } from "dexie";
import { LIMITS } from "@learning-os/schema";

/**
 * A note the learner saved from an answer, kept on this device. It has the shape of `users/{uid}/notes/{noteId}` (private
 * to its author) so the Notes screen and a later sync can move it as it is; nothing here uploads it. Notes belong to a
 * person: each person's notes live in a database named for them, so someone who signs in later on a shared device never
 * sees them.
 */
export interface LocalNote {
  id: string;
  kind: "note" | "highlight";
  /** Markdown. */
  body: string;
  workspaceId: string;
  packId: string;
  conceptId?: string;
  /** The words of the passage the note is about, when it comes from a question on a passage. */
  anchor?: string;
  /** Where a saved explanation ran, so Notes can show that badge. Stays on this device with the note. */
  ranOn?: "device" | "cloud";
  createdAt: number;
  updatedAt: number;
}

export interface NotesStore {
  add(note: LocalNote): Promise<void>;
  /** The notes of one pack in one workspace, newest first. */
  list(workspaceId: string, packId: string): Promise<LocalNote[]>;
  /** Every note in one workspace, newest first. */
  listWorkspace(workspaceId: string): Promise<LocalNote[]>;
  remove(id: string): Promise<void>;
}

export class MemoryNotesStore implements NotesStore {
  private readonly notes = new Map<string, LocalNote>();
  async add(note: LocalNote) {
    this.notes.set(note.id, structuredClone(note));
  }
  async list(workspaceId: string, packId: string) {
    return [...this.notes.values()]
      .filter((n) => n.workspaceId === workspaceId && n.packId === packId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((n) => structuredClone(n));
  }
  async listWorkspace(workspaceId: string) {
    return [...this.notes.values()]
      .filter((n) => n.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((n) => structuredClone(n));
  }
  async remove(id: string) {
    this.notes.delete(id);
  }
}

class NotesDb extends Dexie {
  notes!: Table<LocalNote, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ notes: "id, [workspaceId+packId], createdAt" });
  }
}

export class DexieNotesStore implements NotesStore {
  private readonly db: NotesDb;
  constructor(name: string) {
    this.db = new NotesDb(name);
  }
  async add(note: LocalNote) {
    await this.db.notes.put(note);
  }
  async list(workspaceId: string, packId: string) {
    return (await this.db.notes.where("[workspaceId+packId]").equals([workspaceId, packId]).toArray()).sort((a, b) => b.createdAt - a.createdAt);
  }
  async listWorkspace(workspaceId: string) {
    return (await this.db.notes.filter((note) => note.workspaceId === workspaceId).toArray()).sort((a, b) => b.createdAt - a.createdAt);
  }
  async remove(id: string) {
    await this.db.notes.delete(id);
  }
  close() {
    this.db.close();
  }
}

const stores = new Map<string, NotesStore>();
const dbName = (uid: string) => `learning-os-notes-${uid}`;

/** This person's notes. Memory only where there is no IndexedDB (tests). */
export function notesStore(uid: string): NotesStore {
  let found = stores.get(uid);
  if (!found) {
    found = typeof indexedDB === "undefined" ? new MemoryNotesStore() : new DexieNotesStore(dbName(uid));
    stores.set(uid, found);
  }
  return found;
}

/** Delete one person's notes from this device. Only for a guest who can never sign back in. */
export async function deleteNotesStore(uid: string): Promise<void> {
  const opened = stores.get(uid);
  stores.delete(uid);
  if (opened instanceof DexieNotesStore) opened.close();
  if (typeof indexedDB !== "undefined") await Dexie.delete(dbName(uid));
}

/** A note's text must fit the schema's limit: a longer one is cut and says so. */
export function fitNoteBody(body: string): string {
  const mark = "\n\n[cut]";
  return body.length <= LIMITS.noteBody ? body : `${body.slice(0, LIMITS.noteBody - mark.length)}${mark}`;
}

/** What to save when a learner keeps an explanation. The badge target is stored beside the text, not inside it. */
export function explainNoteBody(variantLabel: string, subject: string, text: string): string {
  return fitNoteBody(`**${variantLabel.replace(/\s+/g, " ").trim()} · ${subject.replace(/\s+/g, " ").trim()}**\n\n${text.trim()}`);
}

/** What to save when a learner keeps an answer to a question about a passage. */
export function passageNoteBody(passage: string, question: string, answer: string): string {
  return fitNoteBody(`> ${passage.replace(/\s+/g, " ").trim()}\n\n**${question.replace(/\s+/g, " ").trim()}**\n\n${answer.trim()}`);
}

/** What to save when a learner keeps a research answer: the answer with its numbered sources. */
export function researchNoteBody(question: string, answerWithChips: string, sources: readonly { uri: string; label: string }[]): string {
  const list = sources.map((s, i) => `${i + 1}. [${s.label}](${s.uri})`).join("\n");
  return fitNoteBody(`**Research: ${question.replace(/\s+/g, " ").trim()}**\n\n${answerWithChips.trim()}${list ? `\n\nSources\n\n${list}` : ""}\n\nWeb sources can be wrong. Check anything important with your teacher or textbook.`);
}

export function newNote(
  fields: Omit<LocalNote, "id" | "kind" | "createdAt" | "updatedAt"> & { kind?: LocalNote["kind"] },
  now = Date.now(),
  id: string = crypto.randomUUID(),
): LocalNote {
  const { kind = "note", ...rest } = fields;
  return { id, kind, createdAt: now, updatedAt: now, ...rest, body: fitNoteBody(rest.body) };
}
