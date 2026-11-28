import { JobSchema, canTransition, type Job, type JobKind } from "@learning-os/schema";
import { MAX_ATTEMPTS, NoRetryError, matches, type JobEvent, type JobFilter, type JobHandler, type JobRunner, type Jobs, type JobStore, type NewJob } from "./types";

/**
 * The real jobs runtime (architecture.md section 3.1): one leader tab runs the queue, every tab can enqueue and watch.
 * Pure of the browser: the store, the leader lock and the cross-tab channel are passed in, so the same code runs in tests
 * (memory store, an always-leader lock, a manual `tick`) and in the app (Dexie, Web Locks, BroadcastChannel).
 */

/** Whichever tab holds the lock runs jobs. `acquire` calls `onLeader` once this tab is leader and resolves when it stops being leader. */
export interface LeaderLock {
  acquire(onLeader: (lost: AbortSignal) => Promise<void>): void;
  release(): void;
}

/** Tells other tabs something changed. The listener must not be called for this tab's own posts. */
export interface JobChannel {
  post(message: JobEvent | { type: "wake" }): void;
  listen(listener: (message: JobEvent | { type: "wake" }) => void): () => void;
  close(): void;
}

export interface Pools {
  device: number;
  cloud: number;
}
export const DEFAULT_POOLS: Pools = { device: 1, cloud: 3 };

export interface RuntimeOptions {
  store: JobStore;
  lock: LeaderLock;
  channel?: JobChannel;
  pools?: Pools;
  now?: () => number;
  newId?: () => string;
  maxAttempts?: number;
  /** Delay before a failed job runs again: grows with the attempt number. */
  backoffMs?: (attempt: number) => number;
  /** How often the leader looks for work it was not told about (another tab enqueued while it slept). */
  pollMs?: number;
  /** Progress writes are at most this often per job. */
  reportEveryMs?: number;
  setTimer?: (fn: () => void, ms: number) => () => void;
  /**
   * True when a handler's failure is only because there is no connection (the app passes "the browser says it is offline").
   * Such a job is held in the queue without spending an attempt, and runs again when `resumeOffline()` is called (on the
   * browser's `online` event) instead of burning its attempts in a few seconds and stopping for good.
   */
  isOffline?: (error: unknown) => boolean;
}

export interface JobRuntime extends Jobs, JobRunner {
  /** One scheduling pass: start every queued job a free pool slot allows. Resolves once they have started, not when they finish. */
  tick(): Promise<void>;
  /** Resolves when no job is running (and nothing queued can start). For tests and for shutting down cleanly. */
  idle(): Promise<void>;
  /** Run again the jobs held for lack of a connection. Call when the connection returns; only the leader tab runs them, and each runs once. */
  resumeOffline(): Promise<void>;
  /** Whether this tab is the leader right now. */
  readonly leader: boolean;
}

const poolOf = (job: Job): keyof Pools => (job.where === "device" ? "device" : "cloud");
const defaultBackoff = (attempt: number) => Math.min(30_000, 1_000 * 2 ** (attempt - 1));
const realTimer = (fn: () => void, ms: number) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

export function createJobRuntime(options: RuntimeOptions): JobRuntime {
  const { store, lock } = options;
  const pools = options.pools ?? DEFAULT_POOLS;
  const now = options.now ?? Date.now;
  const newId = options.newId ?? (() => crypto.randomUUID());
  const maxAttempts = options.maxAttempts ?? MAX_ATTEMPTS;
  const backoff = options.backoffMs ?? defaultBackoff;
  const pollMs = options.pollMs ?? 1_000;
  const reportEveryMs = options.reportEveryMs ?? 250;
  const timer = options.setTimer ?? realTimer;
  const handlers = new Map<JobKind, JobHandler>();
  const listeners = new Set<(e: JobEvent) => void>();
  const running = new Map<string, { abort: AbortController; pool: keyof Pools }>();
  /** Failed jobs wait here before they run again (in memory: after a restart they run at once). */
  const notBefore = new Map<string, number>();
  /** Jobs held because the failure was a missing connection: they wait here until `resumeOffline`, whatever the clock says. */
  const heldOffline = new Set<string>();
  let leader = false;
  let stopped = true;
  let stopPoll: (() => void) | null = null;
  let stopListen: (() => void) | null = null;
  let ticking: Promise<void> | null = null;
  const inflight = new Set<Promise<void>>();

  const emit = (event: JobEvent, fromOther = false) => {
    for (const l of [...listeners]) l(event);
    if (!fromOther) options.channel?.post(event);
  };

  /** Writes to one job run one after another: a progress report, a checkpoint and a state change each read the job and write it back, so overlapping ones would lose each other's fields. */
  const chains = new Map<string, Promise<unknown>>();
  function serial<T>(id: string, work: () => Promise<T>): Promise<T> {
    const run = (chains.get(id) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => undefined);
    chains.set(id, tail);
    void tail.then(() => chains.get(id) === tail && chains.delete(id));
    return run;
  }

  async function save(job: Job, type: JobEvent["type"] = "updated"): Promise<Job> {
    const next = { ...job, updatedAt: now() };
    await store.put(next);
    emit({ type, job: next });
    return next;
  }

  function move(id: string, to: Job["state"], patch: Partial<Job> = {}): Promise<Job | undefined> {
    return serial(id, async () => {
      const job = await store.get(id);
      if (!job || !canTransition(job.state, to)) return job;
      return save({ ...job, ...patch, state: to });
    });
  }

  const free = (pool: keyof Pools) => pools[pool] - [...running.values()].filter((r) => r.pool === pool).length;

  async function runJob(queued: Job): Promise<void> {
    const handler = handlers.get(queued.kind);
    const pool = poolOf(queued);
    const job = await move(queued.id, "running", { attempts: queued.attempts + 1 });
    if (!job || job.state !== "running") return;
    if (!handler) {
      await move(job.id, "failed", { error: `no handler for ${job.kind}` });
      return;
    }
    const abort = new AbortController();
    running.set(job.id, { abort, pool });
    let lastReport = 0;
    try {
      const value = await handler({
        job,
        signal: abort.signal,
        report: (p) => {
          const t = now();
          if (t - lastReport < reportEveryMs && p.done < p.total) return;
          lastReport = t;
          void serial(job.id, async () => {
            const j = await store.get(job.id);
            if (j && j.state === "running") await save({ ...j, progress: { done: p.done, total: p.total, label: p.label ?? j.progress.label } });
          });
        },
        checkpoint: (step) =>
          serial(job.id, async () => {
            const j = await store.get(job.id);
            if (j && j.state === "running") await save({ ...j, step });
          }),
        enqueueChild: (input) => jobs.enqueue({ ...input, parentId: job.id }),
      });
      // Paused or cancelled while it ran: the late result is ignored (move refuses a state change that is not allowed).
      await serial(job.id, async () => {
        const current = await store.get(job.id);
        if (current?.state === "running") await save({ ...current, state: "done", result: value, progress: { ...current.progress, done: Math.max(current.progress.done, current.progress.total) } });
      });
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      await serial(job.id, async () => {
        const current = await store.get(job.id);
        if (current?.state !== "running") return;
        if (options.isOffline?.(error)) {
          // The attempt was not the job's fault: give it back and wait for the connection.
          heldOffline.add(job.id);
          await save({ ...current, state: "queued", attempts: Math.max(0, current.attempts - 1), error: message });
        } else if (!(error instanceof NoRetryError || (error as Error | undefined)?.name === "NoRetryError") && current.attempts < maxAttempts) {
          notBefore.set(job.id, now() + backoff(current.attempts));
          await save({ ...current, state: "queued", error: message });
        } else {
          await save({ ...current, state: "failed", error: message });
        }
      });
    } finally {
      running.delete(job.id);
    }
  }

  async function pass(): Promise<void> {
    if (!leader) return;
    const queued = (await store.list()).filter((j) => j.state === "queued").sort((a, b) => a.createdAt - b.createdAt);
    for (const job of queued) {
      if ((notBefore.get(job.id) ?? 0) > now()) continue;
      if (running.has(job.id)) continue;
      if (heldOffline.has(job.id)) continue;
      const pool = poolOf(job);
      if (free(pool) <= 0) continue;
      notBefore.delete(job.id);
      // Reserve the slot before the first await so two passes cannot start the same job.
      running.set(job.id, { abort: new AbortController(), pool });
      const p: Promise<void> = runJob(job).finally(() => {
        running.delete(job.id);
        inflight.delete(p);
        // A slot freed: queued work behind it may start now.
        if (leader && !stopped) void jobs.tick();
      });
      inflight.add(p);
    }
  }

  const jobs: JobRuntime = {
    get leader() {
      return leader;
    },
    async enqueue(input: NewJob) {
      if (input.id) {
        const existing = await store.get(input.id);
        if (existing) return existing;
      }
      const t = now();
      const job = JobSchema.parse({ id: input.id ?? newId(), kind: input.kind, params: input.params ?? {}, where: input.where ?? "auto", parentId: input.parentId, createdAt: t, updatedAt: t });
      await store.put(job);
      emit({ type: "added", job });
      options.channel?.post({ type: "wake" });
      if (leader) void jobs.tick();
      return job;
    },
    get: (id) => store.get(id),
    async list(filter?: JobFilter) {
      return (await store.list()).filter((j) => matches(j, filter)).sort((a, b) => a.createdAt - b.createdAt);
    },
    async pause(id) {
      // A run the learner paused did not fail: its attempt is given back, so pausing never uses up the retries.
      const before = await store.get(id);
      const job = await move(id, "paused", before?.state === "running" ? { attempts: Math.max(0, before.attempts - 1) } : {});
      if (job?.state === "paused") running.get(id)?.abort.abort();
      return job;
    },
    async resume(id) {
      heldOffline.delete(id);
      const job = await move(id, "queued");
      if (leader) void jobs.tick();
      return job;
    },
    async resumeOffline() {
      if (heldOffline.size === 0) return;
      heldOffline.clear();
      if (leader) await jobs.tick();
    },
    async cancel(id) {
      const job = await move(id, "cancelled");
      if (job?.state === "cancelled") {
        running.get(id)?.abort.abort();
        for (const child of await jobs.list({ parentId: id })) await jobs.cancel(child.id);
      }
      return job;
    },
    async retry(id) {
      notBefore.delete(id);
      heldOffline.delete(id);
      const job = await move(id, "queued", { attempts: 0, error: undefined });
      if (leader) void jobs.tick();
      return job;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    register(kind, handler) {
      handlers.set(kind, handler);
    },
    tick() {
      // Passes never overlap: a call while one is running joins it, then runs once more for anything that arrived meanwhile.
      ticking = (ticking ?? Promise.resolve()).then(pass).finally(() => {
        ticking = null;
      });
      return ticking;
    },
    async idle() {
      for (let guard = 0; guard < 10_000; guard++) {
        await jobs.tick();
        if (inflight.size === 0) return;
        await Promise.allSettled([...inflight]);
      }
    },
    start() {
      if (!stopped) return;
      stopped = false;
      stopListen =
        options.channel?.listen((m) => {
          if (m.type === "wake") {
            if (leader) void jobs.tick();
          } else {
            // Paused or cancelled in another tab while this tab runs it: stop the work here too, not only the row.
            if ((m.job.state === "paused" || m.job.state === "cancelled") && running.has(m.job.id)) running.get(m.job.id)?.abort.abort();
            emit(m, true);
          }
        }) ?? null;
      lock.acquire(async (lost) => {
        if (stopped) return;
        leader = true;
        // Jobs a dead leader left running restart from their last checkpoint; the attempt was not the job's fault.
        for (const j of await store.list()) if (j.state === "running" && !running.has(j.id)) await move(j.id, "queued", { attempts: Math.max(0, j.attempts - 1) });
        await jobs.tick();
        stopPoll = (() => {
          let cancel = () => {};
          const loop = () => {
            cancel = timer(() => {
              if (leader) void jobs.tick();
              loop();
            }, pollMs);
          };
          loop();
          return () => cancel();
        })();
        await new Promise<void>((resolve) => lost.addEventListener("abort", () => resolve(), { once: true }));
        leader = false;
        stopPoll?.();
        stopPoll = null;
      });
    },
    async stop() {
      stopped = true;
      stopPoll?.();
      stopListen?.();
      stopListen = null;
      for (const r of running.values()) r.abort.abort();
      // What was running goes back to the queue for the next leader; nothing is lost.
      for (const j of await store.list()) if (j.state === "running") await move(j.id, "queued", { attempts: Math.max(0, j.attempts - 1) });
      running.clear();
      leader = false;
      lock.release();
      options.channel?.close();
    },
  };
  return jobs;
}

/** A leader lock that is always held: tests and a single-tab setup. */
export function alwaysLeader(): LeaderLock {
  let release: (() => void) | null = null;
  return {
    acquire(onLeader) {
      const controller = new AbortController();
      release = () => controller.abort();
      void onLeader(controller.signal);
    },
    release() {
      release?.();
    },
  };
}

/** The Web Locks leader: the first tab to ask holds "los-jobs-runner" until it closes; another tab waits and takes over from it. */
export function webLocksLeader(locks: LockManager | undefined = typeof navigator === "undefined" ? undefined : navigator.locks): LeaderLock {
  const controller = new AbortController();
  return {
    acquire(onLeader) {
      if (!locks) {
        // No Web Locks (an old browser): every tab runs jobs, which is safe because each job is claimed by moving it to running.
        void onLeader(controller.signal);
        return;
      }
      void locks.request("los-jobs-runner", async () => {
        await onLeader(controller.signal);
      });
    },
    release() {
      controller.abort();
    },
  };
}

/** A BroadcastChannel as a `JobChannel`. A tab does not hear its own posts (BroadcastChannel already guarantees that). */
export function broadcastJobChannel(name = "los-jobs"): JobChannel {
  const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(name);
  return {
    post: (m) => channel?.postMessage(m),
    listen(listener) {
      const on = (e: MessageEvent) => listener(e.data as JobEvent | { type: "wake" });
      channel?.addEventListener("message", on);
      return () => channel?.removeEventListener("message", on);
    },
    close: () => channel?.close(),
  };
}
