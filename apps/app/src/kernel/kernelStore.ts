import Dexie, { type DexieOptions, type Table } from "dexie";
import type { JobQueue, QueuedJob, Trace } from "@learning-os/kernel";

/**
 * What the Kernel keeps on this device between page loads: the cloud tasks waiting for a connection, and a trace of
 * each finished AI run (where it ran, how fast). Both stay in this browser's IndexedDB and are cleared on sign-out.
 * A store that cannot be opened (private window, blocked site data) never throws: the app then works from memory only.
 */

/** A waiting task is dropped after this long: an answer to a question asked two weeks ago is no longer wanted. */
export const JOB_MAX_AGE_MS = 14 * 86_400_000;
export const JOB_MAX_COUNT = 100;
/** A task holding a photo or a file is a person's own material: it is kept for a day, not two weeks. */
export const MEDIA_JOB_MAX_AGE_MS = 86_400_000;
export const hasMedia = (job: QueuedJob): boolean => job.task.parts.some((part) => part.type === "image" || part.type === "file");
/** Traces are kept for 30 days, at most this many. The Usage screen reads them; nothing leaves the device. */
export const TRACE_MAX_AGE_MS = 30 * 86_400_000;
export const TRACE_MAX_COUNT = 1000;
/** Old rows are trimmed once per this many writes, so a write is not a scan. */
const TRIM_EVERY = 25;

/** A trace as stored. `metered` is false for Hybrid Lab runs, which are listed but not counted in totals. */
export interface StoredTrace extends Trace {
  seq?: number;
  metered: boolean;
}

class KernelDb extends Dexie {
  jobs!: Table<QueuedJob, string>;
  traces!: Table<StoredTrace, number>;

  constructor(name: string, options?: DexieOptions) {
    super(name, options);
    this.version(1).stores({ jobs: "id, queuedAt", traces: "++seq, startedAt" });
  }
}

export interface KernelStore {
  /** The Kernel's waiting-work queue, kept across restarts. */
  jobs: JobQueue;
  /** Whether a waiting task is really on this device: false when the write to IndexedDB failed (a private window, blocked site data) and it lives in memory only, so it would not survive closing the tab. */
  isKept(id: string): boolean;
  /** Told how many photo or file tasks were removed for waiting longer than `MEDIA_JOB_MAX_AGE_MS`, so the person is not left wondering. Returns the way to stop listening. */
  onExpired(listener: (count: number) => void): () => void;
  addTrace(trace: Trace, metered: boolean): Promise<void>;
  /** Newest first. */
  traces(limit?: number): Promise<StoredTrace[]>;
  /** Empty both tables. */
  clear(): Promise<void>;
  close(): void;
}

/** A job as stored: the caller's AbortSignal belongs to the screen that asked and cannot be stored. */
const storable = (job: QueuedJob): QueuedJob => ({ ...job, task: { ...job.task, signal: undefined } });

export function openKernelStore(name = "learning-os-kernel", options?: DexieOptions, now: () => number = Date.now): KernelStore {
  let db: KernelDb | null = null;
  try {
    db = new KernelDb(name, options);
  } catch {
    db = null;
  }
  const memoryJobs = new Map<string, QueuedJob>();
  /** Ids whose last write to IndexedDB failed. */
  const unsaved = new Set<string>();
  const expiredListeners = new Set<(count: number) => void>();
  let writes = 0;

  /** Run against IndexedDB; on any failure the caller's fallback applies. */
  async function attempt<T>(work: (db: KernelDb) => Promise<T>, fallback: () => T | Promise<T>): Promise<T> {
    if (!db) return fallback();
    try {
      return await work(db);
    } catch {
      return fallback();
    }
  }

  async function trimJobs(): Promise<void> {
    await attempt(
      async (d) => {
        await d.jobs.where("queuedAt").below(now() - JOB_MAX_AGE_MS).delete();
        const expired = await d.jobs.filter((job) => job.queuedAt < now() - MEDIA_JOB_MAX_AGE_MS && !(job.claimedAt !== undefined && now() - job.claimedAt < 5 * 60_000) && Array.isArray(job.task?.parts) && hasMedia(job)).primaryKeys();
        if (expired.length > 0) {
          await d.jobs.bulkDelete(expired);
          for (const listener of expiredListeners) listener(expired.length);
        }
        const extra = (await d.jobs.count()) - JOB_MAX_COUNT;
        if (extra > 0) await d.jobs.orderBy("queuedAt").limit(extra).delete();
      },
      () => undefined,
    );
  }

  async function trimTraces(): Promise<void> {
    await attempt(
      async (d) => {
        await d.traces.where("startedAt").below(now() - TRACE_MAX_AGE_MS).delete();
        const extra = (await d.traces.count()) - TRACE_MAX_COUNT;
        if (extra > 0) await d.traces.orderBy("startedAt").limit(extra).delete();
      },
      () => undefined,
    );
  }

  const jobs: JobQueue = {
    add: async (job) => {
      const row = storable(job);
      memoryJobs.set(job.id, row);
      await attempt(
        (d) => d.jobs.put(row).then(() => void unsaved.delete(job.id)),
        () => void unsaved.add(job.id),
      );
      await trimJobs();
    },
    all: async () => {
      await trimJobs();
      const rows = await attempt(
        (d) => d.jobs.orderBy("queuedAt").toArray(),
        () => [...memoryJobs.values()].sort((a, b) => a.queuedAt - b.queuedAt),
      );
      // A stored row from an older build that is no longer a job is skipped rather than run.
      return rows.filter((row) => typeof row?.id === "string" && typeof row.task?.kind === "string" && Array.isArray(row.task.parts));
    },
    remove: async (id) => {
      memoryJobs.delete(id);
      unsaved.delete(id);
      await attempt(
        (d) => d.jobs.delete(id),
        () => undefined,
      );
    },
    // One read-write transaction, so two tabs cannot both take the same job.
    claim: async (id, at, leaseMs, by) => {
      const take = (job: QueuedJob | undefined) => (!job || (job.claimedAt !== undefined && at - job.claimedAt < leaseMs) ? undefined : { ...job, claimedAt: at, claimedBy: by });
      const claimed = await attempt(
        (d) =>
          d.transaction("rw", d.jobs, async () => {
            const next = take(await d.jobs.get(id));
            if (next) await d.jobs.put(next);
            return next;
          }),
        () => take(memoryJobs.get(id)),
      );
      if (claimed) memoryJobs.set(id, claimed);
      return claimed;
    },
    release: async (id, attempts, transientFailures) => {
      const release = (job: QueuedJob) => ({ ...job, attempts, ...(transientFailures !== undefined ? { transientFailures } : {}), claimedAt: undefined, claimedBy: undefined });
      const mem = memoryJobs.get(id);
      if (mem) memoryJobs.set(id, release(mem));
      await attempt(
        (d) =>
          d.transaction("rw", d.jobs, async () => {
            const job = await d.jobs.get(id);
            if (job) await d.jobs.put(release(job));
          }),
        () => undefined,
      );
    },
  };

  return {
    jobs,
    onExpired: (listener) => {
      expiredListeners.add(listener);
      return () => void expiredListeners.delete(listener);
    },
    isKept: (id) => db !== null && !unsaved.has(id),
    addTrace: async (trace, metered) => {
      await attempt(
        (d) => d.traces.add({ ...trace, metered }).then(() => undefined),
        () => undefined,
      );
      if (++writes % TRIM_EVERY === 0) await trimTraces();
    },
    traces: (limit = TRACE_MAX_COUNT) =>
      attempt(
        async (d) => {
          const rows = await d.traces.where("startedAt").above(now() - TRACE_MAX_AGE_MS).reverse().limit(limit).toArray();
          return rows.filter((row) => typeof row?.kind === "string" && typeof row.latencyMs === "number");
        },
        () => [],
      ),
    clear: async () => {
      memoryJobs.clear();
      await attempt(
        async (d) => {
          await d.jobs.clear();
          await d.traces.clear();
        },
        () => undefined,
      );
    },
    close: () => db?.close(),
  };
}

/** Sign-out on a shared device: delete a person's whole database. Never throws; a blocked delete is retried by emptying it. */
export async function deleteKernelStore(name: string, options?: DexieOptions): Promise<void> {
  try {
    await new Dexie(name, options).delete();
    return;
  } catch {
    // Blocked by another open tab: empty the tables instead, so nothing readable stays behind.
  }
  const store = openKernelStore(name, options);
  try {
    await store.clear();
  } finally {
    store.close();
  }
}
