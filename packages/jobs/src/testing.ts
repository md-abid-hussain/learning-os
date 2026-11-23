import { JobSchema, canTransition, type Job, type JobKind } from "@learning-os/schema";
import { MAX_ATTEMPTS, matches, type JobEvent, type JobFilter, type JobHandler, type JobRunner, type Jobs, type JobStore, type NewJob } from "./types";

/** In-memory jobs for tests and for screens built before the real runtime lands. Deterministic: nothing runs until `runNext` or `drain`. */

export function createMemoryJobStore(initial: Job[] = []): JobStore {
  const map = new Map(initial.map((j) => [j.id, j]));
  return {
    async get(id) {
      return map.get(id);
    },
    async put(job) {
      map.set(job.id, job);
    },
    async delete(id) {
      map.delete(id);
    },
    async list() {
      return [...map.values()];
    },
  };
}

export interface FakeJobsOptions {
  store?: JobStore;
  now?: () => number;
  newId?: () => string;
  maxAttempts?: number;
}

export interface FakeJobs extends Jobs, JobRunner {
  /** Runs the oldest queued job to its end (done, failed, requeued for a retry, or stopped by pause or cancel). Returns it, or undefined when nothing is queued. */
  runNext(): Promise<Job | undefined>;
  /** Runs until nothing is queued. */
  drain(): Promise<Job[]>;
}

export function createFakeJobs(options: FakeJobsOptions = {}): FakeJobs {
  const store = options.store ?? createMemoryJobStore();
  let clock = 1_000;
  const now = options.now ?? (() => ++clock);
  let counter = 0;
  const newId = options.newId ?? (() => `job-${++counter}`);
  const maxAttempts = options.maxAttempts ?? MAX_ATTEMPTS;
  const handlers = new Map<JobKind, JobHandler>();
  const listeners = new Set<(e: JobEvent) => void>();
  const aborts = new Map<string, AbortController>();

  const emit = (type: JobEvent["type"], job: Job) => {
    for (const l of [...listeners]) l({ type, job });
  };
  async function save(job: Job): Promise<Job> {
    const next = { ...job, updatedAt: now() };
    await store.put(next);
    emit("updated", next);
    return next;
  }
  async function move(id: string, to: Job["state"], patch: Partial<Job> = {}): Promise<Job | undefined> {
    const job = await store.get(id);
    if (!job || !canTransition(job.state, to)) return job;
    return save({ ...job, ...patch, state: to });
  }

  const jobs: FakeJobs = {
    async enqueue(input: NewJob) {
      if (input.id) {
        const existing = await store.get(input.id);
        if (existing) return existing;
      }
      const t = now();
      const job = JobSchema.parse({ id: input.id ?? newId(), kind: input.kind, params: input.params ?? {}, where: input.where ?? "auto", parentId: input.parentId, createdAt: t, updatedAt: t });
      await store.put(job);
      emit("added", job);
      return job;
    },
    get: (id) => store.get(id),
    async list(filter?: JobFilter) {
      return (await store.list()).filter((j) => matches(j, filter)).sort((a, b) => a.createdAt - b.createdAt);
    },
    async pause(id) {
      const job = await move(id, "paused");
      if (job?.state === "paused") aborts.get(id)?.abort();
      return job;
    },
    resume: (id) => move(id, "queued"),
    async cancel(id) {
      const job = await move(id, "cancelled");
      if (job?.state === "cancelled") {
        aborts.get(id)?.abort();
        for (const child of await jobs.list({ parentId: id })) await jobs.cancel(child.id);
      }
      return job;
    },
    retry: (id) => move(id, "queued", { attempts: 0, error: undefined }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    register(kind, handler) {
      handlers.set(kind, handler);
    },
    // The fake has no loop: tests call runNext or drain.
    start() {},
    async stop() {},
    async runNext() {
      const next = (await jobs.list({ state: "queued" }))[0];
      if (!next) return undefined;
      const handler = handlers.get(next.kind);
      const running = await move(next.id, "running", { attempts: next.attempts + 1 });
      if (!running || running.state !== "running") return running;
      if (!handler) return move(running.id, "failed", { error: `no handler for ${next.kind}` });
      const abort = new AbortController();
      aborts.set(running.id, abort);
      let outcome: { ok: true; value: unknown } | { ok: false; error: unknown };
      try {
        outcome = {
          ok: true,
          value: await handler({
            job: running,
            signal: abort.signal,
            report: (p) => {
              void store.get(running.id).then((j) => (j && j.state === "running" ? save({ ...j, progress: { done: p.done, total: p.total, label: p.label ?? j.progress.label } }) : undefined));
            },
            checkpoint: async (step) => {
              const j = await store.get(running.id);
              if (j && j.state === "running") await save({ ...j, step });
            },
            enqueueChild: (input) => jobs.enqueue({ ...input, parentId: running.id }),
          }),
        };
      } catch (error) {
        outcome = { ok: false, error };
      }
      aborts.delete(running.id);
      const current = await store.get(running.id);
      // Paused or cancelled while it ran: the late result is ignored.
      if (!current || current.state !== "running") return current;
      if (outcome.ok) return move(running.id, "done", { result: outcome.value });
      const message = outcome.error instanceof Error ? outcome.error.message : String(outcome.error);
      return current.attempts < maxAttempts ? move(running.id, "queued", { error: message }) : move(running.id, "failed", { error: message });
    },
    async drain() {
      const ran: Job[] = [];
      for (let guard = 0; guard < 10_000; guard++) {
        const job = await jobs.runNext();
        if (!job) return ran;
        ran.push(job);
      }
      throw new Error("drain did not finish");
    },
  };
  return jobs;
}
