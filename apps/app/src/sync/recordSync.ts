import { CourseSchema, MessageSchema, PackSchema, PassageSchema, RECORD_BODY_MAX, SourceSchema, ThreadSchema, recordKey, type Passage, type RecordKind } from "@learning-os/schema";
import { z } from "zod";
import { getKv, setKv, type LearningOsDB } from "@/data/db";
import { removePackAudio } from "@/features/audio/lib/store";
import { NoteRowSchema } from "@/data/notes";
import { readSearchEntry, removeSearchEntry, saveSearchEntry, SEARCH_ENTRY_MAX } from "@/data/searchEntry";

/*
 * Sync of the rebuilt app's own work (courses, unit packs, sources and their passages, tutor threads and messages, personal
 * notes and highlights) to the
 * signed-in person's account: `users/{uid}/records`, one envelope per record (see `RecordDocSchema`). Guests never run this.
 *
 * Last write wins per record. Each device remembers, per record, what the server held when it last looked (a hash of the body
 * and the clock `rev`). A record whose body differs from that memory is "changed here" and is uploaded with a newer clock; a
 * record changed on the server and not here is applied to this device; changed on both, this device's edit wins (it is
 * uploaded after the pull, with a clock above the server's). Deleting leaves a marker so other devices remove it too.
 * Nothing that fails validation on the way in is stored: a record from another version of the app is skipped, not guessed.
 * Jobs, build checkpoints and raw source text stay on the device (the results are what sync).
 */

/** Passages per chunk record: 40 passages of at most 4,000 characters stay under the chunk limit. */
export const PASSAGES_PER_CHUNK = 40;
const STATE_KEY = "sync.records";
/** The pull re-reads this far back: a document committed with an earlier server time but visible later is not missed (re-reads are harmless). */
const CURSOR_OVERLAP_MS = 5_000;
const SYNCABLE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface RemoteRecord {
  key: string;
  kind: RecordKind;
  ref: string;
  parent?: string;
  body: string;
  rev: number;
  deleted?: boolean;
  /** The server's time of the write, in epoch ms. */
  updatedAtMs: number;
}

export interface RecordRemote {
  /** Every record written at or after `sinceMs` (server time), oldest first. Reading the same record twice is harmless. */
  pull(sinceMs: number): Promise<RemoteRecord[]>;
  push(record: { key: string; kind: RecordKind; ref: string; parent?: string; body: string; rev: number; deleted?: boolean }): Promise<void>;
}

interface Known {
  hash: string;
  rev: number;
  deleted?: boolean;
  /**
   * The server holds a version of this record this app cannot read (written by a newer version of the app). It is never
   * overwritten from here, even if it is edited on this device: the edit stays on this device until the app is updated.
   */
  held?: true;
  /** A chunk key last seen in the older, position-cut form: its number means something else now, so no deletion marker is sent for it. */
  legacy?: true;
  /** The hash of the body as the server holds it, when that differs from `hash` (what this device stored after reading it). */
  raw?: string;
  /** When the server wrote the held version: pulls start from there again, so an updated app reads it. */
  heldAt?: number;
}
interface State {
  uid: string;
  cursor: number;
  known: Record<string, Known>;
}

interface Local {
  kind: RecordKind;
  ref: string;
  parent?: string;
  body: string;
}

/** A fast, stable, non-cryptographic hash (cyrb53) of a body: only ever compared with itself. */
function hashOf(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16)}${(h1 >>> 0).toString(16)}:${text.length}`;
}

// ---------------------------------------------------------------- what each record looks like on this device

const CourseRowSchema = z.object({
  id: z.string().regex(SYNCABLE_ID),
  title: z.string().max(200),
  tone: z.enum(["device", "cloud", "warn"]),
  unitIndex: z.number().int().nonnegative(),
  unitCount: z.number().int().nonnegative(),
  unitTitle: z.string().max(300),
  examAt: z.number().optional(),
  cardsDue: z.number().int().nonnegative(),
  weakConcepts: z.array(z.string().max(200)).max(200),
  updatedAt: z.number(),
  course: CourseSchema.optional(),
});
const PackRowSchema = z.object({
  id: z.string().regex(SYNCABLE_ID),
  courseId: z.string().regex(SYNCABLE_ID),
  unitIndex: z.number().int().nonnegative(),
  title: z.string().max(300),
  pack: PackSchema,
  updatedAt: z.number(),
});
const MessageRowSchema = MessageSchema.extend({ threadId: z.string().regex(SYNCABLE_ID), taskId: z.string().max(200).optional() });
const ChunkSchema = z.array(PassageSchema).min(1).max(PASSAGES_PER_CHUNK);

export interface SyncOptions {
  /** Records that are the same on every device (the bundled samples) and are not worth uploading. */
  skip?: (kind: RecordKind, ref: string) => boolean;
  now?: () => number;
}

/**
 * A source or message as the body that syncs: the row, plus the Google "Search suggestions" markup kept for it on this device
 * (it lives apart from the row, under its id), so the other device shows it too. Left out when it does not fit the record.
 */
async function withSearchEntry(db: LearningOsDB, kind: "source" | "message", row: { id: string }): Promise<string> {
  const plain = JSON.stringify(row);
  const html = await readSearchEntry(row.id, db);
  if (!html || html.length > SEARCH_ENTRY_MAX) return plain;
  const body = JSON.stringify({ ...row, searchEntry: html });
  return body.length <= RECORD_BODY_MAX[kind] ? body : plain;
}

/** A pulled source or message: the row without the markup, and the markup back where this device keeps it. The body returned is what `withSearchEntry` would make. */
async function keepSearchEntry<T extends { id: string; searchEntry?: string }>(db: LearningOsDB, row: T): Promise<{ rest: Omit<T, "searchEntry">; body: string }> {
  const { searchEntry, ...rest } = row;
  if (searchEntry) await saveSearchEntry(row.id, searchEntry, db);
  return { rest, body: JSON.stringify(searchEntry ? { ...rest, searchEntry } : rest) };
}

/** Everything on this device that syncs, as bodies keyed by document id. */
export async function collectLocal(db: LearningOsDB, skip: SyncOptions["skip"] = () => false): Promise<Map<string, Local>> {
  const out = new Map<string, Local>();
  const add = (kind: RecordKind, ref: string, body: string, parent?: string) => {
    if (!SYNCABLE_ID.test(ref) || (parent !== undefined && !SYNCABLE_ID.test(parent)) || skip(kind, parent ?? ref)) return;
    out.set(recordKey(kind, ref, parent), { kind, ref, parent, body });
  };
  for (const row of await db.courses.toArray()) add("course", row.id, JSON.stringify(row));
  for (const row of await db.packs.toArray()) add("pack", row.id, JSON.stringify(row));
  // A source still being read keeps its text and job on this device, so another device would see it stuck: it syncs once ready or failed.
  for (const row of await db.sources.toArray()) if (row.status !== "pending") add("source", row.id, await withSearchEntry(db, "source", row));
  for (const row of await db.threads.toArray()) add("thread", row.id, JSON.stringify(row));
  for (const row of await db.messages.toArray()) add("message", row.id, await withSearchEntry(db, "message", row), row.threadId);
  for (const row of await db.notes.toArray()) add("note", row.id, JSON.stringify(row));
  const bySource = new Map<string, Passage[]>();
  for (const p of await db.passages.toArray()) (bySource.get(p.sourceId) ?? bySource.set(p.sourceId, []).get(p.sourceId)!).push(p);
  for (const [sourceId, passages] of bySource) {
    passages.sort((a, b) => a.ord - b.ord);
    // Chunks by `ord` bucket, not by position: with gaps in `ord`, a position-cut chunk would overlap the next one's span.
    const buckets = new Map<number, Passage[]>();
    for (const p of passages) (buckets.get(chunkOf(p.ord)) ?? buckets.set(chunkOf(p.ord), []).get(chunkOf(p.ord))!).push(p);
    for (const [n, rows] of buckets) add("chunk", String(n), JSON.stringify(rows), sourceId);
  }
  return out;
}

/**
 * Store (or, for a deleted marker, remove) one record on this device. Returns the stored body, or null if it was not valid and was
 * skipped. With `dry` nothing is written: it only says whether this app can read the record.
 */
async function applyRemote(db: LearningOsDB, r: RemoteRecord, dry = false): Promise<{ body: string } | { removed: true } | null> {
  if (r.deleted) {
    if (dry) return { removed: true };
    await removeLocal(db, r);
    return { removed: true };
  }
  let json: unknown;
  try {
    json = JSON.parse(r.body);
  } catch {
    return null;
  }
  switch (r.kind) {
    case "course": {
      const row = CourseRowSchema.safeParse(json);
      if (!row.success || row.data.id !== r.ref) return null;
      if (dry) return { body: "" };
      await db.courses.put(row.data);
      return { body: JSON.stringify(row.data) };
    }
    case "pack": {
      const row = PackRowSchema.safeParse(json);
      if (!row.success || row.data.id !== r.ref) return null;
      if (dry) return { body: "" };
      await db.packs.put(row.data);
      return { body: JSON.stringify(row.data) };
    }
    case "source": {
      const row = SourceSchema.safeParse(json);
      if (!row.success || row.data.id !== r.ref) return null;
      if (dry) return { body: "" };
      const kept = await keepSearchEntry(db, row.data);
      await db.sources.put(kept.rest);
      return { body: kept.body };
    }
    case "thread": {
      const row = ThreadSchema.safeParse(json);
      if (!row.success || row.data.id !== r.ref) return null;
      if (dry) return { body: "" };
      await db.threads.put(row.data);
      return { body: JSON.stringify(row.data) };
    }
    case "message": {
      const row = MessageRowSchema.safeParse(json);
      if (!row.success || row.data.id !== r.ref || row.data.threadId !== r.parent) return null;
      if (dry) return { body: "" };
      const kept = await keepSearchEntry(db, row.data);
      await db.messages.put(kept.rest);
      return { body: kept.body };
    }
    case "note": {
      const row = NoteRowSchema.safeParse(json);
      if (!row.success || row.data.id !== r.ref) return null;
      if (dry) return { body: "" };
      await db.notes.put(row.data);
      return { body: JSON.stringify(row.data) };
    }
    case "chunk": {
      const rows = ChunkSchema.safeParse(json);
      const n = Number(r.ref);
      if (!rows.success || !r.parent || !Number.isInteger(n) || rows.data.some((p) => p.sourceId !== r.parent)) return null;
      if (dry) return { body: "" };
      const sourceId = r.parent;
      const [from, to] = chunkSpan(n, rows.data);
      await db.transaction("rw", db.passages, async () => {
        const have = await db.passages.where("sourceId").equals(sourceId).toArray();
        const keep = new Set(rows.data.map((p) => p.id));
        // Only passages in this chunk's own span are replaced: never one that belongs to the next chunk.
        await db.passages.bulkDelete(have.filter((p) => p.ord >= from && p.ord < to && !keep.has(p.id)).map((p) => p.id));
        await db.passages.bulkPut(rows.data);
      });
      return { body: JSON.stringify(rows.data.slice().sort((a, b) => a.ord - b.ord)) };
    }
  }
}

/** The chunk a passage belongs to: by its `ord`, so a chunk always holds the same span of a source, gaps or not. */
export const chunkOf = (ord: number): number => Math.floor(ord / PASSAGES_PER_CHUNK);

/**
 * The span of `ord`s a pulled chunk replaces. A chunk made by this version holds only its own bucket (`chunkOf`), so it owns
 * the whole bucket. One made by an older version was cut by position, so with gaps in `ord` it can reach into the next
 * bucket: it then owns only the span its own passages cover, so applying it never deletes another chunk's passages.
 */
export function chunkSpan(n: number, rows: readonly Pick<Passage, "ord">[]): [number, number] {
  const ords = rows.map((p) => p.ord);
  // Up to the end of its bucket (so passages a source no longer has are cleared), but never below its own first passage: an
  // older chunk that happens to sit inside one bucket may share that bucket with the end of the chunk before it.
  if (rows.every((p) => chunkOf(p.ord) === n)) return [Math.min(...ords), (n + 1) * PASSAGES_PER_CHUNK];
  return [Math.min(...ords), Math.max(...ords) + 1];
}

/** Whether a chunk was cut by an older version (by position): its rows reach outside their bucket. */
export const isLegacyChunk = (n: number, rows: readonly Pick<Passage, "ord">[]): boolean => rows.some((p) => chunkOf(p.ord) !== n);

async function removeLocal(db: LearningOsDB, r: Pick<RemoteRecord, "kind" | "ref" | "parent">): Promise<void> {
  switch (r.kind) {
    case "course":
      return db.courses.delete(r.ref);
    case "pack":
      await db.packs.delete(r.ref);
      // The unit's saved audio goes with it, so deleted material is not left playable on a shared device.
      return removePackAudio(r.ref, db.name);
    case "source":
      await db.sources.delete(r.ref);
      return removeSearchEntry(r.ref, db);
    case "thread":
      return db.threads.delete(r.ref);
    case "message":
      await db.messages.delete(r.ref);
      return removeSearchEntry(r.ref, db);
    case "note":
      return db.notes.delete(r.ref);
    case "chunk": {
      const lo = Number(r.ref) * PASSAGES_PER_CHUNK;
      if (!r.parent || !Number.isInteger(lo)) return;
      await db.passages.where("sourceId").equals(r.parent).filter((p) => p.ord >= lo && p.ord < lo + PASSAGES_PER_CHUNK).delete();
    }
  }
}

/** Which record: its kind and id (a chunk is named by its source). */
export interface RecordRef {
  kind: RecordKind;
  ref: string;
}

export interface RecordSyncResult {
  pulled: number;
  pushed: number;
  /** Records that were refused or could not be sent; they are tried again next round. */
  failed: number;
  /** Records from the server that did not validate and were left alone. */
  skipped: number;
  /** Local edits not sent because the server holds a newer version this app cannot read (see `Known.held`). */
  held: number;
  /** Records changed on another device and also here: this device's version wins (last write) and the other one is replaced. */
  replaced: RecordRef[];
  /** Records the server's readable version replaced edits made here while it was held (after the app was updated): those edits were never sent. */
  heldReplaced: RecordRef[];
  /** Records too large to sync: they stay on this device only. */
  tooLarge: RecordRef[];
  /** The first error of the round, for the caller's "attention" state. */
  error?: unknown;
}

/** One round: pull what changed on the server, then push what changed here. Never throws for a single bad record. */
export async function syncRecords(db: LearningOsDB, uid: string, remote: RecordRemote, options: SyncOptions = {}): Promise<RecordSyncResult> {
  const now = options.now ?? Date.now;
  const result: RecordSyncResult = { pulled: 0, pushed: 0, failed: 0, skipped: 0, held: 0, replaced: [], heldReplaced: [], tooLarge: [] };
  let state = await getKv<State | null>(STATE_KEY, null, db);
  // Another person's memory of the server is never reused.
  if (!state || state.uid !== uid) state = { uid, cursor: 0, known: {} };
  const save = () => setKv(STATE_KEY, state, db);

  // ---- pull
  // Read this device after the network wait, so an edit made during the pull is seen as an edit and not overwritten.
  // Held records are read again each round (from when they were written), so once the app is updated it can read them.
  const heldSince = Object.values(state.known).reduce((min, k) => (k.held && k.heldAt !== undefined ? Math.min(min, k.heldAt) : min), state.cursor);
  const incoming = await remote.pull(Math.max(0, heldSince - CURSOR_OVERLAP_MS));
  let local = await collectLocal(db, options.skip);
  try {
  for (const r of incoming) {
    state.cursor = Math.max(state.cursor, r.updatedAtMs);
    if (options.skip?.(r.kind, r.parent ?? r.ref)) continue;
    const known = state.known[r.key];
    if (known && r.rev < known.rev) continue;
    // The same clock can come back with a different body: two devices wrote in the same millisecond, and the server kept the
    // later write. The server's copy is the one both converge to, so a different body at an equal clock is taken as newer.
    if (known && r.rev === known.rev && (r.deleted ? Boolean(known.deleted) : !known.deleted && [known.hash, known.raw].includes(hashOf(r.body))) && !known.held) continue;
    const mine = local.get(r.key);
    // A version this app cannot read (a newer app wrote it) is left on the server untouched, and is never overwritten from here.
    if (!(await applyRemote(db, r, true))) {
      state.known[r.key] = { hash: known?.hash ?? (mine ? hashOf(mine.body) : ""), rev: r.rev, ...(known?.deleted ? { deleted: true as const } : {}), held: true, heldAt: r.updatedAtMs };
      result.skipped += 1;
      continue;
    }
    // A held record that can now be read: the server's version is newer than anything made here while it was held (those edits
    // were made against an older copy and never sent), so it is applied.
    if (known?.held && (mine ? hashOf(mine.body) !== known.hash : !known.deleted)) result.heldReplaced.push({ kind: r.kind, ref: r.ref });
    const changedHere = known?.held ? false : known ? (mine ? hashOf(mine.body) !== known.hash : !known.deleted) : mine !== undefined;
    if (changedHere) {
      // Edited here too: this device's version is uploaded below with a clock above the server's. The person is told.
      result.replaced.push({ kind: r.kind, ref: r.ref });
      state.known[r.key] = { hash: known?.hash ?? "", rev: r.rev, deleted: known?.deleted };
      continue;
    }
    const applied = await applyRemote(db, r);
    if (!applied) {
      result.skipped += 1;
      continue;
    }
    result.pulled += 1;
    const legacy = r.kind === "chunk" && !r.deleted && isLegacyChunk(Number(r.ref), (JSON.parse(r.body) as { ord: number }[]));
    state.known[r.key] = "removed" in applied ? { hash: "", rev: r.rev, deleted: true } : { hash: hashOf(applied.body), rev: r.rev, ...(hashOf(r.body) !== hashOf(applied.body) ? { raw: hashOf(r.body) } : {}), ...(legacy ? { legacy: true as const } : {}) };
  }
  } finally {
    // Even if applying one record threw (a full disk), what was applied before it is remembered, so it is not sent back as an edit.
    await save();
  }

  // ---- push
  local = await collectLocal(db, options.skip);
  const clock = (known?: Known) => Math.max(now(), (known?.rev ?? 0) + 1);
  let consecutiveFailures = 0;
  const send = async (key: string, entry: Local | { kind: RecordKind; ref: string; parent?: string; body: ""; deleted: true }, known?: Known): Promise<void> => {
    const rev = clock(known);
    try {
      await remote.push({ key, kind: entry.kind, ref: entry.ref, parent: entry.parent, body: entry.body, rev, ...("deleted" in entry ? { deleted: true } : {}) });
      state!.known[key] = "deleted" in entry ? { hash: "", rev, deleted: true } : { hash: hashOf(entry.body), rev };
      result.pushed += 1;
      consecutiveFailures = 0;
    } catch (error) {
      result.failed += 1;
      result.error ??= error;
      consecutiveFailures += 1;
    }
  };
  for (const [key, entry] of local) {
    if (consecutiveFailures >= 3) break; // the server is refusing or unreachable: stop, the rest waits for the next round
    const known = state.known[key];
    if (known?.held) {
      if (known.deleted || known.hash !== hashOf(entry.body)) result.held += 1;
      continue;
    }
    if (known && !known.deleted && known.hash === hashOf(entry.body)) continue;
    // Bigger than the record limit (a very long course): kept on this device only.
    if (entry.body.length > RECORD_BODY_MAX[entry.kind]) {
      result.tooLarge.push({ kind: entry.kind, ref: entry.parent ?? entry.ref });
      continue;
    }
    await send(key, entry, known);
  }
  for (const [key, known] of Object.entries(state.known)) {
    if (consecutiveFailures >= 3) break;
    if (known.deleted || known.held || known.legacy || local.has(key)) continue;
    const [kind, a, b] = key.split("~") as [RecordKind, string, string | undefined];
    await send(key, { kind, ref: b ?? a!, parent: b === undefined ? undefined : a, body: "", deleted: true }, known);
  }
  await save();
  return result;
}
