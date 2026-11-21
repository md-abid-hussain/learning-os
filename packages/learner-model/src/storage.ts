import type { StudyEvent } from "@learning-os/schema";
import type { Snapshot } from "./snapshot";
import type { ProgressSummary } from "./summary";

/** The events of one study session, uploaded as a single document. The id is stable across retries. */
export interface SessionBatch {
  id: string;
  deviceId: string;
  startedAt: number;
  endedAt: number;
  events: StudyEvent[];
}

/** A snapshot with the local arrival number of the last event it covers. The number never leaves the device. */
export interface SnapshotRecord {
  snapshot: Snapshot;
  seq: number;
}

/**
 * Durable local log of every event this device knows about (its own and those downloaded from other devices).
 * All methods are idempotent: appending an event with a known id changes nothing.
 */
export interface EventStore {
  /** Add events. Returns how many were new. Events added with `remote: true` are never uploaded. */
  append(events: readonly StudyEvent[], options?: { remote?: boolean }): Promise<number>;
  /** This device's events that are not yet in a successfully uploaded session, in replay order. */
  readUnsent(): Promise<StudyEvent[]>;
  /** Every known event of a pack, in replay order. */
  readAll(packId: string): Promise<StudyEvent[]>;
  /** Events of a pack that arrived after local arrival number `afterSeq`, plus the newest arrival number. */
  readSince(packId: string, afterSeq: number): Promise<{ events: StudyEvent[]; seq: number }>;
  latestSeq(): Promise<number>;
  /** Fix the grouping of events into a session so that retries upload exactly the same payload. */
  sealSession(session: SessionBatch): Promise<void>;
  /** Sealed sessions not yet marked sent, oldest first. */
  pendingSessions(): Promise<SessionBatch[]>;
  /** Record that a session was uploaded. Its events stop appearing in readUnsent. */
  markSessionSent(sessionId: string): Promise<void>;
  /**
   * Reserve a timestamp for a new event of this device: the larger of `now` and one more than the last
   * timestamp handed out. The last value is stored, so a clock set back or two events in the same millisecond
   * never reorder this device's own events, even across reloads. Atomic.
   */
  nextTs(now: number): Promise<number>;
  /** Packs whose teacher summary still has to be written. Survives reloads. */
  pendingSummaries(): Promise<string[]>;
  addPendingSummaries(packIds: readonly string[]): Promise<void>;
  /** Call only after the summary write succeeded. */
  clearPendingSummary(packId: string): Promise<void>;
  /** Position reached when downloading other devices' sessions. Opaque to this package. */
  getCursor(): Promise<string | null>;
  setCursor(cursor: string | null): Promise<void>;
}

export interface SnapshotStore {
  get(packId: string): Promise<SnapshotRecord | null>;
  put(packId: string, record: SnapshotRecord): Promise<void>;
  delete(packId: string): Promise<void>;
}

export interface DownloadResult {
  sessions: SessionBatch[];
  /** Pass this to the next download to receive only newer sessions. */
  cursor: string | null;
  /** True when the transport stopped at its page cap with more sessions waiting: this is a partial download. */
  hasMore?: boolean;
  /**
   * Set when the download stopped early (a later page failed, or a document could not be read). `sessions` and
   * `cursor` still cover everything before that point, so progress made so far is kept; the cursor never moves
   * past a document that was not delivered.
   */
  error?: unknown;
}

/** The network side of sync. A Firestore implementation lives elsewhere; this package ships only a fake. */
export interface SyncTransport {
  /** Store a session. Uploading the same session id again must not create a duplicate. */
  uploadSession(session: SessionBatch): Promise<void>;
  /** Sessions stored after `cursor` (all of them when null), from any of the learner's devices. */
  downloadSessions(cursor: string | null): Promise<DownloadResult>;
  /** Write the teacher-visible summary for one pack. Last writer wins. */
  writeSummary(summary: ProgressSummary): Promise<void>;
}
