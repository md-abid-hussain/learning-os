import { db, getKv, setKv, type LearningOsDB } from "./db";

/**
 * Google's "Search suggestions" markup for a grounded answer, kept on this device under the id of the source or message it
 * belongs to. Sync carries it inside that record (`searchEntry`), so another device shows it too (see `recordSync`).
 */
export const SEARCH_ENTRY_MAX = 8000;
const key = (id: string) => `searchEntry:${id}`;

export const saveSearchEntry = (id: string, html: string | undefined, database: LearningOsDB = db): Promise<void> => (html ? setKv(key(id), html, database) : Promise.resolve());
export const removeSearchEntry = (id: string, database: LearningOsDB = db): Promise<void> => database.kv.delete(key(id));
export const readSearchEntry = (id: string, database: LearningOsDB = db): Promise<string | undefined> => getKv<string | undefined>(key(id), undefined, database);
