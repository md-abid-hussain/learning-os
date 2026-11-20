import { estimateTextTokens, estimateTokens } from "./limits";
import { route } from "./router";
import type { Decision, Env, GenerateRequest, ModelAdapter, Part, RejectCode, TaskSpec, Trace } from "./types";

export interface Task extends Omit<TaskSpec, "inputTokensEst"> {
  parts: Part[];
  system?: string;
  schema?: unknown;
  maxOutputTokens?: number;
  inputTokensEst?: number;
  signal?: AbortSignal;
}

export class KernelError extends Error {
  constructor(
    public code: RejectCode,
    public decision: Decision,
  ) {
    super(code);
    this.name = "KernelError";
  }
}

export type RunResult =
  | { status: "done"; text: string; trace: Trace }
  | { status: "queued"; jobId: string; reason: string };

export interface QueuedJob {
  id: string;
  task: Task;
  queuedAt: number;
}

/** Storage for work waiting for a connection. Wave 3 replaces the in-memory one with IndexedDB. */
export interface JobQueue {
  add(job: QueuedJob): Promise<void>;
  all(): Promise<QueuedJob[]>;
  remove(id: string): Promise<void>;
}

export function memoryQueue(): JobQueue {
  const jobs = new Map<string, QueuedJob>();
  return {
    add: async (job) => void jobs.set(job.id, job),
    all: async () => [...jobs.values()],
    remove: async (id) => void jobs.delete(id),
  };
}

export interface KernelOptions {
  adapter: ModelAdapter;
  env: () => Env;
  queue?: JobQueue;
  onTrace?: (trace: Trace) => void;
  now?: () => number;
  newId?: () => string;
}

export interface Kernel {
  /** What would happen to this task right now, without running it. */
  plan(task: Task): Decision;
  run(task: Task, onChunk?: (text: string) => void): Promise<RunResult>;
  /** Run everything that was queued while offline. Returns the number completed. */
  drain(): Promise<number>;
  queued(): Promise<number>;
}

export function createKernel(options: KernelOptions): Kernel {
  const queue = options.queue ?? memoryQueue();
  const now = options.now ?? (() => Date.now());
  const newId = options.newId ?? (() => crypto.randomUUID());

  const spec = (task: Task): TaskSpec => ({
    kind: task.kind,
    needs: task.needs,
    privacy: task.privacy,
    urgency: task.urgency,
    chunkable: task.chunkable,
    queueIfOffline: task.queueIfOffline,
    inputTokensEst: task.inputTokensEst ?? estimateTokens(task.parts, task.system),
  });

  const plan = (task: Task) => route(spec(task), options.env());

  async function execute(task: Task, decision: Extract<Decision, { action: "run" }>, onChunk?: (text: string) => void) {
    const taskId = newId();
    const startedAt = now();
    let firstChunkMs: number | null = null;
    const request: GenerateRequest = {
      mode: decision.mode,
      modelClass: decision.modelClass,
      system: task.system,
      parts: task.parts,
      schema: task.schema,
      maxOutputTokens: task.maxOutputTokens,
      signal: task.signal,
    };
    const result = await options.adapter.generate(request, (chunk) => {
      if (firstChunkMs === null) firstChunkMs = now() - startedAt;
      onChunk?.(chunk);
    });
    const trace: Trace = {
      taskId,
      kind: task.kind,
      target: result.source,
      plannedTarget: decision.target,
      mode: decision.mode,
      modelClass: decision.modelClass,
      reason: decision.reason,
      chunked: decision.chunked,
      fellBack: result.source !== decision.target,
      startedAt,
      firstChunkMs,
      latencyMs: now() - startedAt,
      inTokensEst: result.inTokens ?? spec(task).inputTokensEst,
      outTokensEst: result.outTokens ?? estimateTextTokens(result.text),
    };
    options.onTrace?.(trace);
    return { status: "done" as const, text: result.text, trace };
  }

  async function run(task: Task, onChunk?: (text: string) => void): Promise<RunResult> {
    const decision = plan(task);
    if (decision.action === "reject") throw new KernelError(decision.code, decision);
    if (decision.action === "queue") {
      const job: QueuedJob = { id: newId(), task, queuedAt: now() };
      await queue.add(job);
      return { status: "queued", jobId: job.id, reason: decision.reason };
    }
    return execute(task, decision, onChunk);
  }

  async function drain(): Promise<number> {
    let completed = 0;
    for (const job of await queue.all()) {
      const decision = plan(job.task);
      if (decision.action !== "run") continue; // still offline or over the limit: leave it queued
      await execute(job.task, decision);
      await queue.remove(job.id);
      completed += 1;
    }
    return completed;
  }

  return { plan, run, drain, queued: async () => (await queue.all()).length };
}
