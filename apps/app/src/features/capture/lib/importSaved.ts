import type { LearningOsDB } from "@/data/db";
import { personalDb } from "@/data/db";
import { addNoteOnce } from "@/data/notes";
import { savedAck, savedList, type SavedItem } from "./bridge";

/** The same saved passage always gets the same note id, so pulling it twice (a refresh, a second tab, a lost ack) never doubles it. */
export const noteIdForSaved = (savedId: string): string => `nx${savedId.replace(/[^A-Za-z0-9]/g, "").slice(0, 48)}`;

/** Put saved passages in Notes (Personal workspace, this device) and tell the extension each one arrived. Returns how many are new. */
export async function importSaved(items: readonly SavedItem[], database: LearningOsDB = personalDb, ack: (id: string) => Promise<void> = savedAck, now = Date.now()): Promise<number> {
  let added = 0;
  for (const item of items) {
    const id = noteIdForSaved(item.id);
    if (id.length <= 2) continue;
    try {
      if (await addNoteOnce(id, { source: "typed", text: item.body }, database, now)) added++;
    } catch {
      // This one could not be stored (too long once escaped, storage full): leave it unacknowledged and go on with the rest.
      continue;
    }
    await ack(item.id);
  }
  return added;
}

/**
 * Pull the passages saved in the Chrome extension into Notes. Silent where the extension does not answer (another
 * browser, extension off): resolves with 0. Nothing here talks to a server.
 */
export async function pullSavedPassages(database: LearningOsDB = personalDb): Promise<number> {
  let items: SavedItem[];
  try {
    items = await savedList();
  } catch {
    return 0;
  }
  return importSaved(items, database);
}

let inFlight: Promise<number> | null = null;

/** One pull at a time in this tab (a screen mounted twice, or Home and Notes in quick succession, share it). */
export function pullSavedOnce(): Promise<number> {
  inFlight ??= pullSavedPassages().finally(() => {
    inFlight = null;
  });
  return inFlight;
}
