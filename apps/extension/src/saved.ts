import { LIMITS } from "@learning-os/schema";

/**
 * A passage kept for the learner's Personal workspace. The extension does not sign in (see the pull request), so a saved
 * passage waits here, on this browser, until the learner copies it into the web app's Notes.
 */
export interface SavedPassage {
  id: string;
  text: string;
  url: string;
  title: string;
  savedAt: number;
}

export const SAVED_KEY = "saved";
export const MAX_SAVED = 100;

/** The note as the web app's Notes screen expects it: Markdown, the passage quoted, the source named. Cut to the schema's limit. */
export function noteBody(passage: Pick<SavedPassage, "text" | "url" | "title">): string {
  const source = passage.url ? `\n\nSource: ${passage.title ? `[${passage.title.replace(/[[\]]/g, "")}](${passage.url})` : passage.url}` : "";
  const body = `> ${passage.text.replace(/\s+/g, " ").trim()}${source}`;
  const mark = "\n\n[cut]";
  return body.length <= LIMITS.noteBody ? body : `${body.slice(0, LIMITS.noteBody - mark.length)}${mark}`;
}

/** Add a passage to the front of the list, drop an identical one saved before, keep the newest `MAX_SAVED`. */
export function addSaved(list: readonly SavedPassage[], passage: SavedPassage): SavedPassage[] {
  return [passage, ...list.filter((p) => !(p.text === passage.text && p.url === passage.url))].slice(0, MAX_SAVED);
}

export async function loadSaved(): Promise<SavedPassage[]> {
  const stored = await chrome.storage.local.get(SAVED_KEY);
  return Array.isArray(stored[SAVED_KEY]) ? (stored[SAVED_KEY] as SavedPassage[]) : [];
}

export async function saveSaved(list: SavedPassage[]): Promise<void> {
  await chrome.storage.local.set({ [SAVED_KEY]: list });
}
