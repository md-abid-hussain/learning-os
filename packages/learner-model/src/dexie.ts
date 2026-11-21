import Dexie, { type DexieOptions, type Table } from "dexie";
import type { StudyEvent } from "@learning-os/schema";
import { compareKeys, compareStrings } from "./order";
import type { EventStore, SessionBatch, SnapshotRecord, SnapshotStore } from "./storage";

interface EventRow {
  /** Local arrival number, assigned by IndexedDB. */
  seq?: number;
  id: string;
  packId: string;
  /** 1 once the event is in an uploaded session, or arrived from another device. IndexedDB cannot index booleans. */
  sent: 0 | 1;
  event: StudyEvent;
}

interface SessionRow {
  id: string;
  sent: 0 | 1;
  startedAt: number;
  session: SessionBatch;
}

interface SnapshotRow {
  packId: string;
  record: SnapshotRecord;
}

interface MetaRow {
  key: string;
  value: unknown;
}

/** The browser database: event outbox and log, sealed sessions, snapshots and sync position. */
export class LearnerDb extends Dexie {
  events!: Table<EventRow, number>;
  sessions!: Table<SessionRow, string>;
  snapshots!: Table<SnapshotRow, string>;
  meta!: Table<MetaRow, string>;

  /**
   * `rekey` maps a stored pack key to its current form and returns the same string when it is already current. It runs
   * once, when a database created before pack ids were scoped to a workspace (MD-343) is opened: every stored event,
   * unsent session and pending summary is rewritten, and the snapshots (derived data) are dropped so they rebuild.
   */
  constructor(name = "learning-os-learner-model", options?: DexieOptions, rekey?: (packKey: string) => string) {
    super(name, options);
    const stores = {
      events: "++seq, &id, packId, sent",
      sessions: "id, sent",
      snapshots: "packId",
      meta: "key",
    };
    this.version(1).stores(stores);
    this.version(2)
      .stores(stores)
      .upgrade(async (tx) => {
        if (rekey === undefined) return;
        await tx.table<EventRow>("events").toCollection().modify((row) => {
          const key = rekey(row.packId);
          if (key === row.packId) return;
          row.packId = key;
          row.event = { ...row.event, packId: key };
        });
        await tx.table<SessionRow>("sessions").toCollection().modify((row) => {
          row.session = { ...row.session, events: row.session.events.map((e) => (rekey(e.packId) === e.packId ? e : { ...e, packId: rekey(e.packId) })) };
        });
        await tx.table("snapshots").clear();
        const pending = await tx.table<MetaRow>("meta").get(PENDING_SUMMARIES_KEY);
        if (pending !== undefined) {
          const mapped = [...new Set((pending.value as string[]).map(rekey))].sort();
          await tx.table<MetaRow>("meta").put({ key: PENDING_SUMMARIES_KEY, value: mapped });
        }
      });
  }
}

const CURSOR_KEY = "syncCursor";
const LAST_TS_KEY = "lastTs";
const PENDING_SUMMARIES_KEY = "pendingSummaries";

/** Event outbox and log on IndexedDB. Survives reloads; every method is idempotent. */
export class DexieEventStore implements EventStore {
  constructor(private readonly db: LearnerDb) {}

  async append(events: readonly StudyEvent[], options: { remote?: boolean } = {}): Promise<number> {
    const sent = options.remote === true ? 1 : 0;
    return this.db.transaction("rw", this.db.events, async () => {
      const existing = await this.db.events.where("id").anyOf(events.map((e) => e.id)).toArray();
      const known = new Set(existing.map((r) => r.id));
      const rows: EventRow[] = [];
      for (const event of events) {
        if (known.has(event.id)) continue;
        known.add(event.id);
        rows.push({ id: event.id, packId: event.packId, sent, event });
      }
      await this.db.events.bulkAdd(rows);
      return rows.length;
    });
  }

  async readUnsent(): Promise<StudyEvent[]> {
    const rows = await this.db.events.where("sent").equals(0).toArray();
    return rows.map((r) => r.event).sort(compareKeys);
  }

  async readAll(packId: string): Promise<StudyEvent[]> {
    const rows = await this.db.events.where("packId").equals(packId).toArray();
    return rows.map((r) => r.event).sort(compareKeys);
  }

  async readSince(packId: string, afterSeq: number): Promise<{ events: StudyEvent[]; seq: number }> {
    return this.db.transaction("r", this.db.events, async () => {
      const rows = await this.db.events.where("seq").above(afterSeq).filter((r) => r.packId === packId).toArray();
      return { events: rows.map((r) => r.event).sort(compareKeys), seq: await this.latestSeq() };
    });
  }

  async latestSeq(): Promise<number> {
    const last = await this.db.events.orderBy("seq").last();
    return last?.seq ?? 0;
  }

  async sealSession(session: SessionBatch): Promise<void> {
    await this.db.transaction("rw", this.db.sessions, async () => {
      if ((await this.db.sessions.get(session.id)) === undefined) {
        await this.db.sessions.add({ id: session.id, sent: 0, startedAt: session.startedAt, session });
      }
    });
  }

  async pendingSessions(): Promise<SessionBatch[]> {
    const rows = await this.db.sessions.where("sent").equals(0).toArray();
    return rows
      .map((r) => r.session)
      .sort((a, b) => a.startedAt - b.startedAt || compareStrings(a.id, b.id));
  }

  async markSessionSent(sessionId: string): Promise<void> {
    await this.db.transaction("rw", this.db.sessions, this.db.events, async () => {
      const row = await this.db.sessions.get(sessionId);
      if (row === undefined || row.sent === 1) return;
      await this.db.events.where("id").anyOf(row.session.events.map((e) => e.id)).modify({ sent: 1 });
      await this.db.sessions.put({ ...row, sent: 1, session: { ...row.session, events: [] } });
    });
  }

  async nextTs(now: number): Promise<number> {
    return this.db.transaction("rw", this.db.meta, async () => {
      const last = ((await this.db.meta.get(LAST_TS_KEY))?.value as number | undefined) ?? -1;
      const next = Math.max(Math.floor(now), last + 1);
      await this.db.meta.put({ key: LAST_TS_KEY, value: next });
      return next;
    });
  }

  async pendingSummaries(): Promise<string[]> {
    return ((await this.db.meta.get(PENDING_SUMMARIES_KEY))?.value as string[] | undefined) ?? [];
  }

  async addPendingSummaries(packIds: readonly string[]): Promise<void> {
    await this.db.transaction("rw", this.db.meta, async () => {
      const current = new Set(await this.pendingSummaries());
      for (const id of packIds) current.add(id);
      await this.db.meta.put({ key: PENDING_SUMMARIES_KEY, value: [...current].sort() });
    });
  }

  async clearPendingSummary(packId: string): Promise<void> {
    await this.db.transaction("rw", this.db.meta, async () => {
      const current = (await this.pendingSummaries()).filter((id) => id !== packId);
      await this.db.meta.put({ key: PENDING_SUMMARIES_KEY, value: current });
    });
  }

  async getCursor(): Promise<string | null> {
    return ((await this.db.meta.get(CURSOR_KEY))?.value as string | null | undefined) ?? null;
  }

  async setCursor(cursor: string | null): Promise<void> {
    await this.db.meta.put({ key: CURSOR_KEY, value: cursor });
  }
}

export class DexieSnapshotStore implements SnapshotStore {
  constructor(private readonly db: LearnerDb) {}

  async get(packId: string): Promise<SnapshotRecord | null> {
    return (await this.db.snapshots.get(packId))?.record ?? null;
  }

  async put(packId: string, record: SnapshotRecord): Promise<void> {
    await this.db.snapshots.put({ packId, record });
  }

  async delete(packId: string): Promise<void> {
    await this.db.snapshots.delete(packId);
  }
}

/** Open the browser stores. Pass `options` (for example a fake-indexeddb factory) in tests. */
export function openDexieStorage(name?: string, options?: DexieOptions, rekey?: (packKey: string) => string): {
  db: LearnerDb;
  events: DexieEventStore;
  snapshots: DexieSnapshotStore;
} {
  const db = new LearnerDb(name, options, rekey);
  return { db, events: new DexieEventStore(db), snapshots: new DexieSnapshotStore(db) };
}
