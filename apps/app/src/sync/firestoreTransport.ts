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
import { EVENT_SCHEMA_VERSION, EventBatchSchema, ProgressDocSchema, personalWorkspaceId, progressDocId, splitStateDocId } from "@learning-os/schema";

/*
 * The Firestore side of learner sync (system design 3.1 and 3.2). Relative imports only, so the emulator tests in
 * tests/rules can load this file directly.
 *
 * Writes go through Firestore's persistent cache: offline, a write's promise stays pending until the server answers.
 * Every write is therefore bounded by a timeout, and a write that is still in flight is never queued a second time.
 */

/** Why a write was not attempted or did not finish. `code` is stable; the message is for developers only. */
export class SyncError extends Error {
  readonly code: "no-workspace" | "timeout" | "in-flight" | "conflict" | "quarantined" | "invalid";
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
  /** Other workspaces that also hold this pack (a unit assigned by several classes): each gets the summary too. */
  alsoIn?(packKey: string): string[];
  /** Give up waiting for the server after this long. Default 20 s. */
  timeoutMs?: number;
  /** Sessions per page when downloading. Default 50. */
  pageSize?: number;
  /** Most pages per download call. Default 100 (5,000 sessions): a cap that is hit leaves the download incomplete. */
  maxPages?: number;
  /**
   * Told about a downloaded document that could not be read (wrong version or shape). The download stops at it and
   * reports it as an error: the cursor never moves past it, so a newer version of the app can still read it.
   */
  onSkipped?(info: { sessionId: string; reason: string }): void;
  /** A write that has not settled after this long is issued again (the identical-copy check makes that safe). Default 5 minutes. */
  stuckAfterMs?: number;
  /** A session the rules refused this many times, with no identical copy on the server, is set aside until the app restarts. Default 3. */
  maxConflicts?: number;
  /** Told when a session is set aside. */
  onQuarantined?(info: { sessionId: string; attempts: number }): void;
  /**
   * A class that keeps refusing the learner's summary (a member who was removed gets "permission denied" every round) is
   * reported here after `dropAfterDenials` refusals in a row, and only once the server confirms the person has no membership
   * in it, so the app can stop trying it. A success starts the count again.
   */
  onWorkspaceDenied?(workspaceId: string): void;
  /** Refusals in a row, with the pack present in the class, before `onWorkspaceDenied`. Default 3. */
  dropAfterDenials?: number;
  /**
   * Where refused-session counts are kept between page loads (a set-aside session stays set aside after a restart, and is tried
   * again after `quarantineRetryMs`). Without it they are kept in memory only.
   */
  quarantineStore?: { load(): Record<string, { attempts: number; at: number }>; save(value: Record<string, { attempts: number; at: number }>): void };
  /**
   * Where session documents this app cannot read (a newer version wrote them, or the document is damaged) are remembered between
   * page loads. Such a document is skipped so the sessions after it keep downloading, and it is read again, by id, after
   * `quarantineRetryMs`.
   */
  unreadableStore?: { load(): Record<string, { at: number; reason: string }>; save(value: Record<string, { at: number; reason: string }>): void };
  /** Told, once per document, when a session document is set aside as unreadable. */
  onUnreadable?(info: { sessionId: string; reason: string }): void;
  /** How long a set-aside session waits before it is tried again. Default 24 hours. */
  quarantineRetryMs?: number;
  /** Clock for the stuck-write expiry; tests replace it. */
  now?(): number;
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
  /** Refusals in a row per class (see `onWorkspaceDenied`). Declared up here: the code below the `return` only holds hoisted functions. */
  const denials = new Map<string, number>();
  const sessionRef = (id: string) => doc(db, "users", uid, "events", id);

  const stuckAfterMs = options.stuckAfterMs ?? 5 * 60_000;
  const maxConflicts = options.maxConflicts ?? 3;
  const now = options.now ?? Date.now;
  // A write is dropped from these when it settles, or when it has been pending for `stuckAfterMs` (then it is issued again).
  const uploads = new Map<string, { promise: Promise<void>; since: number }>();
  const summaryWrites = new Map<string, { since: number }>();
  /** Refusals per session with no identical copy on the server, and when the last one was (kept between page loads when a store is given). */
  const conflicts = new Map<string, number>();
  const conflictAt = new Map<string, number>();
  const retryMs = options.quarantineRetryMs ?? 24 * 3_600_000;
  try {
    for (const [id, v] of Object.entries(options.quarantineStore?.load() ?? {})) {
      if (typeof v?.attempts === "number" && typeof v?.at === "number") {
        conflicts.set(id, v.attempts);
        conflictAt.set(id, v.at);
      }
    }
  } catch {
    // A damaged store is the same as none.
  }
  /** Session documents set aside as unreadable, and when they were last looked at. */
  const unreadable = new Map<string, { at: number; reason: string }>();
  try {
    for (const [id, v] of Object.entries(options.unreadableStore?.load() ?? {})) if (typeof v?.at === "number") unreadable.set(id, { at: v.at, reason: String(v.reason ?? "") });
  } catch {
    // A damaged store is the same as none.
  }
  const saveUnreadable = () => {
    try {
      options.unreadableStore?.save(Object.fromEntries(unreadable));
    } catch {
      // Kept in memory for this page load.
    }
  };
  const saveConflicts = () => {
    try {
      options.quarantineStore?.save(Object.fromEntries([...conflicts].map(([id, attempts]) => [id, { attempts, at: conflictAt.get(id) ?? 0 }])));
    } catch {
      // Kept in memory for this page load.
    }
  };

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
      if (!same) {
        const attempts = (conflicts.get(session.id) ?? 0) + 1;
        conflicts.set(session.id, attempts);
        conflictAt.set(session.id, now());
        saveConflicts();
        if (attempts >= maxConflicts) options.onQuarantined?.({ sessionId: session.id, attempts });
        throw new SyncError("conflict", `Session ${session.id} was refused and no identical copy exists.`, { cause: error });
      }
    }
  }

  /**
   * True when this learner is a member of the workspace and the server says the pack has no document there, or refuses the read
   * (the rules refuse a read of a document that does not exist). Anything else (not a member, membership unreadable, offline,
   * timeout, an App Check failure) counts as "not missing": the refusal is a real fault.
   */
  async function packMissing(workspaceId: string, packId: string): Promise<boolean> {
    let absent: boolean;
    try {
      absent = !(await withTimeout(getDocFromServer(doc(db, "workspaces", workspaceId, "packs", packId)), timeoutMs)).exists();
    } catch (error) {
      if (codeOf(error) !== "permission-denied") return false;
      absent = true;
    }
    if (!absent) return false;
    // The rules refuse the read of a pack that is not there, but they refuse it for a non-member too, and an App Check or sign-in
    // failure looks the same. Only a person who is a member of the workspace has "no such pack there yet"; for anyone else, or
    // when membership cannot be read, the refusal is a real fault and is reported (not hidden as "nothing to report to").
    try {
      return (await withTimeout(getDocFromServer(doc(db, "workspaces", workspaceId, "members", uid)), timeoutMs)).exists();
    } catch {
      return false;
    }
  }

  return {
    uploadSession(session) {
      // Retried while the first try is still queued: wait for that one instead of queueing the same write again.
      // A refused session that keeps being refused stays sealed on this device but is no longer tried every round.
      if ((conflicts.get(session.id) ?? 0) >= maxConflicts && now() - (conflictAt.get(session.id) ?? 0) >= retryMs) {
        // Set aside long enough: one more try (a fresh count, so a session still refused is set aside again after three more).
        conflicts.delete(session.id);
        conflictAt.delete(session.id);
        saveConflicts();
      }
      if ((conflicts.get(session.id) ?? 0) >= maxConflicts) {
        return Promise.reject(new SyncError("quarantined", `Session ${session.id} was refused ${maxConflicts} times and is set aside.`));
      }
      let entry = uploads.get(session.id);
      if (!entry || now() - entry.since >= stuckAfterMs) {
        const promise = upload(session);
        const created = { promise, since: now() };
        uploads.set(session.id, created);
        const drop = () => {
          if (uploads.get(session.id) === created) uploads.delete(session.id);
        };
        promise.then(drop, drop);
        entry = created;
      }
      return withTimeout(entry.promise, timeoutMs);
    },

    async downloadSessions(cursor): Promise<DownloadResult> {
      const sessions: SessionBatch[] = [];
      let position = decodeCursor(cursor);
      let next = cursor;
      // Set-aside documents that have waited long enough are read again, by id (a few reads at most, not a re-download): a newer
      // version of this app may now read what an older one could not.
      const due = [...unreadable].filter(([, v]) => now() - v.at >= retryMs).slice(0, 20);
      for (const [id] of due) {
        try {
          const again = await withTimeout(getDocFromServer(sessionRef(id)), timeoutMs);
          if (!again.exists()) unreadable.delete(id); // gone from the server: nothing to read
          else {
            const parsed = RemoteSessionSchema.safeParse(again.data());
            if (parsed.success) {
              sessions.push({ id, ...parsed.data } as SessionBatch);
              unreadable.delete(id);
            } else unreadable.set(id, { at: now(), reason: parsed.error.issues[0]?.message ?? "invalid" });
          }
        } catch {
          // Offline or refused: tried again next round, the clock is not restarted.
        }
      }
      if (due.length > 0) saveUnreadable();
      const events = collection(db, "users", uid, "events");
      for (let page = 0; page < maxPages; page++) {
        const base = [orderBy("createdAt"), orderBy(documentId())] as const;
        const q = position
          ? query(events, ...base, startAfter(position.at, position.id), limit(pageSize))
          : query(events, ...base, limit(pageSize));
        let snap;
        try {
          snap = await withTimeout(getDocsFromServer(q), timeoutMs);
        } catch (error) {
          if (page === 0 && sessions.length === 0) throw error; // nothing delivered yet: an ordinary failed download
          // Keep what was already delivered (a set-aside document read again by id, or an earlier page): it is no longer in the
          // set-aside list, so dropping it here would lose it. The next round continues from the cursor.
          return { sessions, cursor: next, error };
        }
        for (const d of snap.docs) {
          const at = d.get("createdAt") as unknown;
          if (!(at instanceof Timestamp)) continue; // cannot be ordered; a server-written document always has it
          const parsed = RemoteSessionSchema.safeParse(d.data());
          if (!parsed.success) {
            // Set it aside and go on: a document this app cannot read (a newer version wrote it, or it is damaged) must not hold up
            // every session after it. It stays on the server untouched, is remembered here, and is read again after a day.
            const reason = parsed.error.issues[0]?.message ?? "invalid";
            const first = !unreadable.has(d.id);
            unreadable.set(d.id, { at: now(), reason });
            saveUnreadable();
            options.onSkipped?.({ sessionId: d.id, reason });
            if (first) options.onUnreadable?.({ sessionId: d.id, reason });
            position = { at, id: d.id };
            next = encodeCursor(at, d.id);
            continue;
          }
          position = { at, id: d.id };
          next = encodeCursor(at, d.id);
          sessions.push({ id: d.id, ...parsed.data } as SessionBatch);
        }
        if (snap.docs.length < pageSize) return { sessions, cursor: next };
      }
      return { sessions, cursor: next, hasMore: true };
    },

    async writeSummary(summary: ProgressSummary): Promise<void> {
      const scoped = splitStateDocId(summary.packId);
      const packId = scoped?.packId ?? summary.packId;
      // The app keys a person's study data by their Personal workspace whatever pack it is (`packKeyFor`). A key scoped to it
      // says nothing about where the pack lives, so the pack's own id is what finds its workspace (a class that assigned it).
      const ownScope = scoped !== null && scoped.workspaceId === personalWorkspaceId(uid);
      const lookup = ownScope ? packId : summary.packId;
      const first = options.workspaceOf(lookup);
      const targets = [...new Set([...(first === null ? [] : [first]), ...(options.alsoIn?.(lookup) ?? [])])];
      if (targets.length === 0) throw new SyncError("no-workspace", `Pack ${summary.packId} is not in a workspace on the server.`);
      // Every workspace is tried; a failure is reported after the others had their turn. The first one that is a real fault is the
      // one reported: a class with nothing to report to yet, or a write still in flight, must not hide a refusal in another class.
      let failure: unknown;
      let real: unknown;
      for (const workspaceId of targets) {
        try {
          await writeTo(summary, scoped, packId, ownScope, workspaceId);
          denials.delete(workspaceId);
        } catch (error) {
          failure ??= error;
          const quiet = error instanceof SyncError && (error.code === "no-workspace" || error.code === "in-flight");
          if (!quiet) real ??= error;
          // A removed member's pack read is refused too, so that failure arrives as "no-workspace" with the refusal as its cause.
          if (codeOf(error) === "permission-denied" || (error instanceof SyncError && codeOf(error.cause) === "permission-denied")) noteDenied(workspaceId);
        }
      }
      if (real !== undefined) throw real;
      if (failure !== undefined) throw failure;
    },
  };

  function noteDenied(workspaceId: string): void {
    const n = (denials.get(workspaceId) ?? 0) + 1;
    if (n < (options.dropAfterDenials ?? 3)) return void denials.set(workspaceId, n);
    denials.delete(workspaceId);
    // Refusals alone are not proof (a token or App Check that has not recovered gives the same): the class is dropped only when
    // the server itself says this person has no membership there. A person can always read their own membership document.
    void getDocFromServer(doc(db, "workspaces", workspaceId, "members", uid)).then(
      (member) => {
        if (!member.exists()) options.onWorkspaceDenied?.(workspaceId);
      },
      () => undefined,
    );
  }

  async function writeTo(summary: ProgressSummary, scoped: ReturnType<typeof splitStateDocId>, packId: string, ownScope: boolean, workspaceId: string): Promise<void> {
    // The pack key names its workspace; a summary never goes to a different one.
    if (scoped !== null && !ownScope && scoped.workspaceId !== workspaceId) throw new SyncError("invalid", `Summary of ${summary.packId} does not belong to workspace ${workspaceId}.`);
      const id = progressDocId(uid, packId);
      const key = `${workspaceId}/${id}`;
      // An older write of this summary is still queued; the newer one waits for the next round (the pack stays pending).
      const earlier = summaryWrites.get(key);
      if (earlier && now() - earlier.since < stuckAfterMs) throw new SyncError("in-flight", "An earlier summary write has not finished.");
      // The document holds the bare pack id: it lives inside the workspace already.
      const data = { ...summary, packId, uid, updatedAt: serverTimestamp() };
      const checked = ProgressDocSchema.safeParse(data);
      if (!checked.success) throw new SyncError("invalid", `Summary of ${summary.packId} is not a valid document: ${checked.error.message}`);
      const created = { since: now() };
      summaryWrites.set(key, created);
      const write = setDoc(doc(db, "workspaces", workspaceId, "progress", id), data).finally(() => {
        if (summaryWrites.get(key) === created) summaryWrites.delete(key);
      });
      try {
        await withTimeout(write, timeoutMs);
      } catch (error) {
        // The rules refuse a summary for a pack whose document is not in the workspace (not published or downloaded there yet):
        // nothing to report to yet, not a fault. Any other refusal is still reported.
        if (codeOf(error) === "permission-denied" && (await packMissing(workspaceId, packId))) {
          throw new SyncError("no-workspace", `Pack ${summary.packId} has no document in workspace ${workspaceId} yet.`, { cause: error });
        }
        throw error;
      }
  }
}
