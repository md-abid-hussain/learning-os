import {
  Timestamp,
  collection,
  doc,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  type Firestore,
} from "firebase/firestore";
import { z } from "zod";
import type { DownloadResult, ProgressSummary, SessionBatch, SyncTransport } from "@learning-os/learner-model";
import { EVENT_SCHEMA_VERSION, EventBatchSchema, ProgressDocSchema, progressDocId, splitStateDocId } from "@learning-os/schema";

/*
 * The Firestore side of learner sync (system design 3.1 and 3.2). Relative imports only, so the emulator tests in
 * tests/rules can load this file directly.
 *
 * Writes go through Firestore's persistent cache: offline, a write's promise stays pending until the server answers.
 * Every write is therefore bounded by a timeout, and a write that is still in flight is never queued a second time.
 */

/** Why a write was not attempted or did not finish. `code` is stable; the message is for developers only. */
export class SyncError extends Error {
  readonly code: "no-workspace" | "timeout" | "in-flight" | "conflict" | "invalid";
  constructor(code: SyncError["code"], message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "SyncError";
    this.code = code;
  }
}

export interface FirestoreTransportOptions {
  db: Firestore;
  uid: string;
  /**
   * The workspace a pack's teacher summary goes to, or null when the pack is not in any workspace on the server
   * (a local-only pack has nobody to report to). Null keeps the summary pending without counting as a failure.
   * It is given the summary's pack key: "workspaceId~packId" (`stateDocId`), or a bare pack id from older data.
   */
  workspaceOf(packKey: string): string | null;
  /** Give up waiting for the server after this long. Default 20 s. */
  timeoutMs?: number;
  /** Sessions per page when downloading. Default 50. */
  pageSize?: number;
  /** Most pages per download call. Default 100 (5,000 sessions): a cap that is hit leaves the download incomplete. */
  maxPages?: number;
  /** Told about downloaded documents that were skipped (wrong version or shape). */
  onSkipped?(info: { sessionId: string; reason: string }): void;
}

const codeOf = (error: unknown): string | undefined =>
  typeof error === "object" && error !== null ? (error as { code?: string }).code : undefined;

/** Bound a promise. The underlying write is not cancelled: Firestore keeps it queued and finishes it when online. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new SyncError("timeout", "The server did not answer in time.")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** What a remote session document must have; its events are validated one by one by `syncOnce`, so one bad event costs only itself. */
const RemoteSessionSchema = z.object({
  schemaVersion: z.literal(EVENT_SCHEMA_VERSION),
  deviceId: z.string().min(1).max(64),
  startedAt: z.number().int().nonnegative(),
  endedAt: z.number().int().nonnegative(),
  events: z.array(z.unknown()).min(1).max(300),
});

const CURSOR = /^(\d+):(\d+):(.+)$/;

export const encodeCursor = (createdAt: Timestamp, id: string): string => `${createdAt.seconds}:${createdAt.nanoseconds}:${id}`;

export function decodeCursor(cursor: string | null): { at: Timestamp; id: string } | null {
  const match = cursor === null ? null : CURSOR.exec(cursor);
  if (!match) return null; // an unreadable cursor means "from the start": sessions are idempotent, so that is safe
  return { at: new Timestamp(Number(match[1]), Number(match[2])), id: match[3]! };
}

export function createFirestoreTransport(options: FirestoreTransportOptions): SyncTransport {
  const { db, uid } = options;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const pageSize = options.pageSize ?? 50;
  const maxPages = options.maxPages ?? 100;
  const sessionRef = (id: string) => doc(db, "users", uid, "events", id);

  const uploads = new Map<string, Promise<void>>();
  const summaryWrites = new Set<string>();

  /** The rules refuse a second create of a session document. If it exists with the same events, an earlier try succeeded. */
  async function alreadyUploaded(session: SessionBatch): Promise<boolean> {
    const existing = await getDocFromServer(sessionRef(session.id));
    if (!existing.exists()) return false;
    const stored = existing.get("events") as unknown;
    if (!Array.isArray(stored) || stored.length !== session.events.length) return false;
    return stored.every((e, i) => (e as { id?: unknown } | null)?.id === session.events[i]?.id);
  }

  async function upload(session: SessionBatch): Promise<void> {
    const data = {
      schemaVersion: EVENT_SCHEMA_VERSION,
      deviceId: session.deviceId,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      events: session.events,
      eventCount: session.events.length,
      createdAt: serverTimestamp(),
    };
    const checked = EventBatchSchema.safeParse(data);
    if (!checked.success) throw new SyncError("invalid", `Session ${session.id} is not a valid document: ${checked.error.message}`);
    try {
      // Plain create, never merge: a session document is written once and never changed.
      await setDoc(sessionRef(session.id), data);
    } catch (error) {
      if (codeOf(error) !== "permission-denied") throw error;
      let same: boolean;
      try {
        same = await alreadyUploaded(session);
      } catch {
        throw error; // could not check (offline): report the original refusal and retry next round
      }
      if (!same) throw new SyncError("conflict", `Session ${session.id} was refused and no identical copy exists.`, { cause: error });
    }
  }

  return {
    uploadSession(session) {
      // Retried while the first try is still queued: wait for that one instead of queueing the same write again.
      let pending = uploads.get(session.id);
      if (!pending) {
        pending = upload(session).finally(() => uploads.delete(session.id));
        uploads.set(session.id, pending);
      }
      return withTimeout(pending, timeoutMs);
    },

    async downloadSessions(cursor): Promise<DownloadResult> {
      const sessions: SessionBatch[] = [];
      let position = decodeCursor(cursor);
      let next = cursor;
      const events = collection(db, "users", uid, "events");
      for (let page = 0; page < maxPages; page++) {
        const base = [orderBy("createdAt"), orderBy(documentId())] as const;
        const q = position
          ? query(events, ...base, startAfter(position.at, position.id), limit(pageSize))
          : query(events, ...base, limit(pageSize));
        const snap = await withTimeout(getDocsFromServer(q), timeoutMs);
        for (const d of snap.docs) {
          const at = d.get("createdAt") as unknown;
          if (!(at instanceof Timestamp)) continue; // cannot be ordered; a server-written document always has it
          position = { at, id: d.id };
          next = encodeCursor(at, d.id);
          const parsed = RemoteSessionSchema.safeParse(d.data());
          if (!parsed.success) {
            options.onSkipped?.({ sessionId: d.id, reason: parsed.error.issues[0]?.message ?? "invalid" });
            continue;
          }
          sessions.push({ id: d.id, ...parsed.data } as SessionBatch);
        }
        if (snap.docs.length < pageSize) break;
      }
      return { sessions, cursor: next };
    },

    async writeSummary(summary: ProgressSummary): Promise<void> {
      const scoped = splitStateDocId(summary.packId);
      const packId = scoped?.packId ?? summary.packId;
      const workspaceId = options.workspaceOf(summary.packId);
      if (workspaceId === null) throw new SyncError("no-workspace", `Pack ${summary.packId} is not in a workspace on the server.`);
      // The pack key names its workspace; a summary never goes to a different one.
      if (scoped !== null && scoped.workspaceId !== workspaceId) throw new SyncError("invalid", `Summary of ${summary.packId} does not belong to workspace ${workspaceId}.`);
      const id = progressDocId(uid, packId);
      const key = `${workspaceId}/${id}`;
      // An older write of this summary is still queued; the newer one waits for the next round (the pack stays pending).
      if (summaryWrites.has(key)) throw new SyncError("in-flight", "An earlier summary write has not finished.");
      // The document holds the bare pack id: it lives inside the workspace already.
      const data = { ...summary, packId, uid, updatedAt: serverTimestamp() };
      const checked = ProgressDocSchema.safeParse(data);
      if (!checked.success) throw new SyncError("invalid", `Summary of ${summary.packId} is not a valid document: ${checked.error.message}`);
      summaryWrites.add(key);
      const write = setDoc(doc(db, "workspaces", workspaceId, "progress", id), data).finally(() => summaryWrites.delete(key));
      await withTimeout(write, timeoutMs);
    },
  };
}
