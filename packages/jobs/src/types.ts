import type { Job, JobKind, JobState } from "@learning-os/schema";

/**
 * The jobs contract (architecture.md section 3.1). P1 implements it (Dexie store, Web Locks leader, pools, BroadcastChannel);
 * every other package codes against these types and the in-memory fake in `@learning-os/jobs/testing`.
 *
 * What the contract promises, so a fake and the real runtime behave alike:
 * - A job moves only along `JOB_TRANSITIONS` in `@learning-os/schema`.
 * - A running job gets an `AbortSignal`; pause and cancel abort it and its late result is ignored.
 * - Work is split into idempotent steps: a handler calls `checkpoint(step)` after each, and a restarted job sees its last
 *   `job.step` and carries on from there.
 * - Cancelling a job cancels its children. A parent is `done` only after the handler returns (the handler awaits or ignores
 *   its children as it chooses).
 * - Jobs are local; only their results (a unit's pack, a source) sync.
 */

export interface NewJob {
  kind: JobKind;
  params?: Record<string, unknown>;
  where?: Job["where"];
  parentId?: string;
  /** A caller-chosen id, to make an enqueue idempotent (a second enqueue with the same id returns the first job). */
  id?: string;
}

export interface JobProgressInput {
  done: number;
  total: number;
  label?: string;
}

export interface JobContext {
  job: Job;
  signal: AbortSignal;
  /** Report progress; the runtime throttles broadcasts. */
  report(progress: JobProgressInput): void;
  /** Record that `step` is complete, so a restart resumes after it. */
  checkpoint(step: string): Promise<void>;
  /** Queue a child job (for example one per unit). */
  enqueueChild(input: Omit<NewJob, "parentId">): Promise<Job>;
}

/** Throw this from a handler when trying again cannot help (the page was refused, the content is blocked): the job fails at once with this message instead of spending its attempts. */
export class NoRetryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoRetryError";
  }
}

/** What a kind of job does. Resolve with the result, or throw to fail (the runtime retries up to its attempt limit). */
export type JobHandler = (ctx: JobContext) => Promise<unknown>;

export interface JobFilter {
  state?: JobState | readonly JobState[];
  kind?: JobKind;
  parentId?: string;
}

export type JobEvent = { type: "added" | "updated" | "removed"; job: Job };
export type Unsubscribe = () => void;

/** What screens use: enqueue, watch, pause, cancel, retry. */
export interface Jobs {
  enqueue(input: NewJob): Promise<Job>;
  get(id: string): Promise<Job | undefined>;
  list(filter?: JobFilter): Promise<Job[]>;
  pause(id: string): Promise<Job | undefined>;
  resume(id: string): Promise<Job | undefined>;
  cancel(id: string): Promise<Job | undefined>;
  /** Failed or cancelled back to queued, with the attempt count reset and the last step kept. */
  retry(id: string): Promise<Job | undefined>;
  /** Every change, in every tab (the real runtime uses a BroadcastChannel); the listener is also called for the caller's own changes. */
  subscribe(listener: (event: JobEvent) => void): Unsubscribe;
}

/** What the app's boot code uses: register what each kind does, and start the leader loop. */
export interface JobRunner {
  register(kind: JobKind, handler: JobHandler): void;
  start(): void;
  stop(): Promise<void>;
}

/** Where jobs are kept (IndexedDB in the app). */
export interface JobStore {
  get(id: string): Promise<Job | undefined>;
  put(job: Job): Promise<void>;
  delete(id: string): Promise<void>;
  list(): Promise<Job[]>;
}

export const ACTIVE_STATES: readonly JobState[] = ["queued", "running", "paused"];
export const MAX_ATTEMPTS = 3;

export function matches(job: Job, filter: JobFilter | undefined): boolean {
  if (!filter) return true;
  if (filter.kind && job.kind !== filter.kind) return false;
  if (filter.parentId !== undefined && job.parentId !== filter.parentId) return false;
  if (filter.state) {
    const states = Array.isArray(filter.state) ? filter.state : [filter.state];
    if (!states.includes(job.state)) return false;
  }
  return true;
}
