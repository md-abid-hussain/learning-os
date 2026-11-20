import type { StudyEvent } from "@learning-os/schema";
import { compareKeys, compareStrings } from "./order";
import { SESSION } from "./params";
import type {
  DownloadResult,
  EventStore,
  SessionBatch,
  SnapshotRecord,
  SnapshotStore,
  SyncTransport,
} from "./storage";
import type { ProgressSummary } from "./summary";

interface Stored {
  seq: number;
  event: StudyEvent;
  sent: boolean;
}

interface StoredSession {
  session: SessionBatch;
  sent: boolean;
}

/** In-memory event store for tests and for environments without IndexedDB. */
export class MemoryEventStore implements EventStore {
  private seq = 0;
  private readonly events = new Map<string, Stored>();
  private readonly sessions = new Map<string, StoredSession>();
  private cursor: string | null = null;
  private lastTs = -1;
  private readonly summaries = new Set<string>();

  async append(events: readonly StudyEvent[], options: { remote?: boolean } = {}): Promise<number> {
    let added = 0;
    for (const event of events) {
      if (this.events.has(event.id)) continue;
      this.seq += 1;
      this.events.set(event.id, { seq: this.seq, event: structuredClone(event), sent: options.remote === true });
      added += 1;
    }
    return added;
  }

  async readUnsent(): Promise<StudyEvent[]> {
    return [...this.events.values()]
      .filter((s) => !s.sent)
      .map((s) => structuredClone(s.event))
      .sort(compareKeys);
  }

  async readAll(packId: string): Promise<StudyEvent[]> {
    return [...this.events.values()]
      .filter((s) => s.event.packId === packId)
      .map((s) => structuredClone(s.event))
      .sort(compareKeys);
  }

  async readSince(packId: string, afterSeq: number): Promise<{ events: StudyEvent[]; seq: number }> {
    const events = [...this.events.values()]
      .filter((s) => s.seq > afterSeq && s.event.packId === packId)
      .map((s) => structuredClone(s.event))
      .sort(compareKeys);
    return { events, seq: this.seq };
  }

  async latestSeq(): Promise<number> {
    return this.seq;
  }

  async sealSession(session: SessionBatch): Promise<void> {
    if (!this.sessions.has(session.id)) {
      this.sessions.set(session.id, { session: structuredClone(session), sent: false });
    }
  }

  async pendingSessions(): Promise<SessionBatch[]> {
    return [...this.sessions.values()]
      .filter((s) => !s.sent)
      .map((s) => structuredClone(s.session))
      .sort((a, b) => a.startedAt - b.startedAt || compareStrings(a.id, b.id));
  }

  async markSessionSent(sessionId: string): Promise<void> {
    const stored = this.sessions.get(sessionId);
    if (stored === undefined || stored.sent) return;
    for (const e of stored.session.events) {
      const row = this.events.get(e.id);
      if (row) row.sent = true;
    }
    stored.sent = true;
    stored.session = { ...stored.session, events: [] };
  }

  async nextTs(now: number): Promise<number> {
    this.lastTs = Math.max(Math.floor(now), this.lastTs + 1);
    return this.lastTs;
  }

  async pendingSummaries(): Promise<string[]> {
    return [...this.summaries].sort();
  }

  async addPendingSummaries(packIds: readonly string[]): Promise<void> {
    for (const id of packIds) this.summaries.add(id);
  }

  async clearPendingSummary(packId: string): Promise<void> {
    this.summaries.delete(packId);
  }

  async getCursor(): Promise<string | null> {
    return this.cursor;
  }

  async setCursor(cursor: string | null): Promise<void> {
    this.cursor = cursor;
  }
}

export class MemorySnapshotStore implements SnapshotStore {
  private readonly records = new Map<string, SnapshotRecord>();

  async get(packId: string): Promise<SnapshotRecord | null> {
    const record = this.records.get(packId);
    return record ? structuredClone(record) : null;
  }

  async put(packId: string, record: SnapshotRecord): Promise<void> {
    this.records.set(packId, structuredClone(record));
  }

  async delete(packId: string): Promise<void> {
    this.records.delete(packId);
  }
}

/**
 * A fake of the cloud side of sync. Share one instance between several simulated devices to test that they
 * converge. It enforces the rules the real store will: at most 300 events per session, and uploading a
 * session id twice stores it once.
 */
export class MemorySyncTransport implements SyncTransport {
  private readonly stored: { session: SessionBatch }[] = [];
  private readonly ids = new Set<string>();
  readonly summaries = new Map<string, ProgressSummary>();
  /** Number of accepted upload calls, including repeats of a session id. */
  uploadCalls = 0;
  /** Make the next `n` network calls fail, to test retries. */
  failNext = 0;

  private maybeFail(): void {
    if (this.failNext > 0) {
      this.failNext -= 1;
      throw new Error("Simulated network failure");
    }
  }

  async uploadSession(session: SessionBatch): Promise<void> {
    this.maybeFail();
    if (session.events.length > SESSION.maxEvents) throw new RangeError("session has more than 300 events");
    this.uploadCalls += 1;
    if (this.ids.has(session.id)) return;
    this.ids.add(session.id);
    this.stored.push({ session: structuredClone(session) });
  }

  async downloadSessions(cursor: string | null): Promise<DownloadResult> {
    this.maybeFail();
    const after = cursor === null ? 0 : Number(cursor);
    return {
      sessions: this.stored.slice(after).map((s) => structuredClone(s.session)),
      cursor: String(this.stored.length),
    };
  }

  async writeSummary(summary: ProgressSummary): Promise<void> {
    this.maybeFail();
    this.summaries.set(summary.packId, structuredClone(summary));
  }

  /** Sessions as stored, oldest upload first. */
  get sessions(): SessionBatch[] {
    return this.stored.map((s) => structuredClone(s.session));
  }
}
