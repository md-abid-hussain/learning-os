import { LIMITS } from "@learning-os/schema";
import { ExternalMessageSchema } from "./capture/types";

/**
 * A passage kept for the learner's Personal workspace. The extension does not sign in, so a saved passage waits here, on
 * this browser, until the web app (open in this Chrome) pulls it into Notes with `saved.list` and `saved.ack`.
 */
export interface SavedPassage {
  id: string;
  text: string;
  url: string;
  title: string;
  savedAt: number;
  /** Set when the app has put it in Notes; it is not offered again. */
  handedOffAt?: number;
}

/** A saved passage as the app receives it: the note body is made here, the same text "Copy note" gives. */
export interface SavedForApp {
  id: string;
  body: string;
  url: string;
  title: string;
  savedAt: number;
}

export type SavedReply = { ok: true; saved: SavedForApp[] } | { ok: true } | { ok: false; error: "bad-request" | "not-found" };

export const SAVED_KEY = "saved";
export const MAX_SAVED = 100;

/** The note as the web app's Notes screen expects it: Markdown, the passage quoted, the source named. Cut to the schema's limit. */
export function noteBody(passage: Pick<SavedPassage, "text" | "url" | "title">): string {
  const source = passage.url ? `\n\nSource: ${passage.title ? `[${passage.title.replace(/[[\]]/g, "")}](${passage.url})` : passage.url}` : "";
  const body = `> ${passage.text.replace(/\s+/g, " ").trim()}${source}`;
  const mark = "\n\n[cut]";
  return body.length <= LIMITS.noteBody ? body : `${body.slice(0, LIMITS.noteBody - mark.length)}${mark}`;
}

/**
 * Add a passage to the front of the list and keep the newest `MAX_SAVED`. The same passage saved again keeps its first id
 * (and whether the app already has it), so it never becomes a second note.
 */
export function addSaved(list: readonly SavedPassage[], passage: SavedPassage): SavedPassage[] {
  const same = (p: SavedPassage) => p.text === passage.text && p.url === passage.url;
  const earlier = list.find(same);
  const next: SavedPassage = earlier ? { ...passage, id: earlier.id, ...(earlier.handedOffAt !== undefined ? { handedOffAt: earlier.handedOffAt } : {}) } : passage;
  return [next, ...list.filter((p) => !same(p))].slice(0, MAX_SAVED);
}

/** The pure core of `saved.list` and `saved.ack`. Returns the reply and the list after it; any other message is refused. */
export function answerSaved(raw: unknown, list: readonly SavedPassage[], now: number): { reply: SavedReply; list: SavedPassage[] } {
  const parsed = ExternalMessageSchema.safeParse(raw);
  if (!parsed.success) return { reply: { ok: false, error: "bad-request" }, list: [...list] };
  const message = parsed.data;
  if (message.type === "saved.list") {
    const saved = list.filter((p) => p.handedOffAt === undefined).map((p) => ({ id: p.id, body: noteBody(p), url: p.url, title: p.title, savedAt: p.savedAt }));
    return { reply: { ok: true, saved }, list: [...list] };
  }
  if (message.type !== "saved.ack") return { reply: { ok: false, error: "bad-request" }, list: [...list] };
  if (!list.some((p) => p.id === message.id)) return { reply: { ok: false, error: "not-found" }, list: [...list] };
  return { reply: { ok: true }, list: list.map((p) => (p.id === message.id && p.handedOffAt === undefined ? { ...p, handedOffAt: now } : p)) };
}

export async function loadSaved(): Promise<SavedPassage[]> {
  const stored = await chrome.storage.local.get(SAVED_KEY);
  return Array.isArray(stored[SAVED_KEY]) ? (stored[SAVED_KEY] as SavedPassage[]) : [];
}

/** Read, change, write, one at a time (the panel saves while the app may be acknowledging), like the inbox. */
export async function updateSaved(change: (list: SavedPassage[]) => SavedPassage[]): Promise<SavedPassage[]> {
  return navigator.locks.request("learning-os-saved", async () => {
    const next = change(await loadSaved());
    await chrome.storage.local.set({ [SAVED_KEY]: next });
    return next;
  });
}
