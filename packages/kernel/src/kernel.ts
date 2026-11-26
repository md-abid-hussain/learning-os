import { runAfter, runBefore, type CodeCheck, type CodeChecksSpec } from "./codeChecks";
import { createPacer, type PacingConfig } from "./pacing";
import { estimateTextTokens, estimateTokens } from "./limits";
import {
  DEFAULT_BUCKETS,
  DEFAULT_RETRY,
  abortError,
  createTokenBucket,
  realSleep,
  withRetry,
  type BucketConfig,
  type RetryOptions,
  type Sleep,
  type TokenBucket,
} from "./ratelimit";
import { DEVICE_FIRST_WORD_LIMIT_MS, escalationDecision, profileOf, type EscalationDecision, type EscalationReason } from "./policy";
import { effectiveProfile, startFor } from "./overrides";
import { route } from "./router";
import type {
  CloudNeed,
  CodeExecutionResult,
  Decision,
  Env,
  FunctionCall,
  FunctionDeclaration,
  GenerateRequest,
  GenerateResult,
  AudioOutput,
  SpeechSpec,
  SamplingMode,
  GroundingSource,
  GroundingSupport,
  ModelAdapter,
  ModelClass,
  Part,
  RejectCode,
  TaskSpec,
  Trace,
  Turn,
} from "./types";

/** Why a cloud call is waiting, and for how long when that is known. */
export interface TaskWait {
  reason: "pacing" | "retry";
  delayMs?: number;
}

export interface Task extends Omit<TaskSpec, "inputTokensEst"> {
  /** The new user message. */
  parts: Part[];
  /** Earlier turns of a conversation (cloud only; implies the "chat" need). */
  history?: Turn[];
  system?: string;
  schema?: unknown;
  /** Local functions the model may call (cloud only; implies "tools.functions"). */
  functions?: FunctionDeclaration[];
  /** Model-side code execution (cloud only; implies "tools.code"). */
  codeExecution?: boolean;
  /** Google Search grounding (cloud only; implies "tools.search"). */
  searchGrounding?: boolean;
  /** URL context: the model reads the URLs in the prompt (cloud only; implies "url-context"). */
  urlContext?: boolean;
  /** Which passages the task sends, for the trace ("used 6 passages"). */
  scopeTrace?: Trace["scope"];
  /**
   * Work the Kernel does in plain code around the run, for a model that cannot call tools: the learner's sums and unit
   * conversions and the best passage are checked first and handed to the model as facts; the sums in its answer are
   * checked afterwards. The result is in the trace as "checked in code". Plain data, so a queued task can carry it.
   */
  codeChecks?: CodeChecksSpec;
  maxOutputTokens?: number;
  /** A higher limit for a run in the cloud, where the model spends part of the limit on thinking before the answer (a JSON answer cut off midway fails as INVALID_JSON). The device keeps `maxOutputTokens`. */
  cloudMaxOutputTokens?: number;
  /**
   * Told when this task's cloud call is waiting for the cloud: queued behind the pacing limiter, or backing off after a
   * busy answer. Called again with `undefined` when the wait is over. Runtime only: it is not kept with a queued task.
   */
  onWait?: (wait: TaskWait | undefined) => void;
  /** Speak the text with these voices (cloud only; implies "speech"). Used by the `speak` kind. */
  speech?: SpeechSpec;
  /** On-device sampling. Default "most-predictable" for every kind of task; ask for "balanced" when variety matters. */
  sampling?: SamplingMode;
  inputTokensEst?: number;
  signal?: AbortSignal;
}

/**
 * What a task needs from the cloud, from its content as well as its explicit `needs`.
 * A caller who forgets to declare a PDF or a tool still gets routed correctly.
 */
export function deriveNeeds(task: Task): CloudNeed[] {
  const needs = new Set<CloudNeed>(task.needs ?? []);
  const scan = (parts: Part[]) => {
    for (const part of parts) {
      if (part.type === "file") needs.add(part.mimeType === "application/pdf" ? "pdf" : "audio");
      if (part.type === "functionCall" || part.type === "functionResponse") needs.add("tools.functions");
    }
  };
  scan(task.parts);
  for (const turn of task.history ?? []) scan(turn.parts);
  if (task.history && task.history.length > 0) needs.add("chat");
  if (task.functions && task.functions.length > 0) needs.add("tools.functions");
  if (task.codeExecution) needs.add("tools.code");
  if (task.searchGrounding) needs.add("tools.search");
  if (task.urlContext) needs.add("url-context");
  if (task.speech) needs.add("speech");
  return [...needs];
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

export interface DoneResult {
  status: "done";
  text: string;
  trace: Trace;
  functionCalls?: FunctionCall[];
  groundingSources?: GroundingSource[];
  groundingSupports?: GroundingSupport[];
  /** Google's Search suggestions HTML for a grounded answer: show it unchanged beside the answer. */
  searchEntryPoint?: string;
  codeExecutions?: CodeExecutionResult[];
  /** Speech made by a `speak` task. */
  audio?: AudioOutput;
  /** What code checked before and after the model ran (also in `trace.codeChecks`). */
  codeChecks?: CodeCheck[];
  /** `estimated` is true when the SDK gave no counts and these are the Kernel's estimate. */
  usage: { inTokens: number; outTokens: number; estimated: boolean; thoughtTokens?: number; totalTokens?: number };
}

export type RunResult = DoneResult | { status: "queued"; jobId: string; reason: string };

export interface QueuedJob {
  id: string;
  task: Task;
  queuedAt: number;
  /** The browser tab that queued it, set by the app (the Kernel ignores it). Lets another tab tell whose job this is. */
  origin?: string;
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
  /** Called with the result of a queued job that has just run after a reconnect, so the screen that queued it can pick it up. */
  onJobDone?: (job: QueuedJob, result: DoneResult) => void;
  now?: () => number;
  newId?: () => string;
  /**
   * Pacing for cloud calls. Buckets default to `DEFAULT_BUCKETS`; retry defaults to a 2 s base, a 60 s cap
   * and 5 attempts. Pass `false` to switch either off.
   */
  limits?: { buckets?: Partial<Record<ModelClass, BucketConfig>> | false; retry?: RetryOptions | false };
  sleep?: Sleep;
  /** Concurrency and requests-per-minute for cloud calls, read at each call (so Remote Config can change it). Absent or `false`: no pacing (the app passes its Remote Config values). */
  pacing?: (() => PacingConfig) | false;
  random?: () => number;
  /** How long a device run may go without a first word before it moves to the cloud. Defaults to `DEVICE_FIRST_WORD_LIMIT_MS`. */
  firstWordLimitMs?: number;
}

export interface Kernel {
  /** What would happen to this task right now, without running it. */
  plan(task: Task): Decision;
  /** Whether a task may move to the cloud for this reason right now, by the handoff policy: never offline or under a device-only policy. */
  canEscalate(task: Task, reason: EscalationReason): EscalationDecision;
  run(task: Task, onChunk?: (text: string) => void): Promise<RunResult>;
  /** Run everything that was queued while offline. Returns the number completed. */
  drain(): Promise<number>;
  /** Remove a queued job. Returns false if it was not queued (already run or unknown). */
  cancel(jobId: string): Promise<boolean>;
  queued(): Promise<number>;
}

export function createKernel(options: KernelOptions): Kernel {
  const queue = options.queue ?? memoryQueue();
  const now = options.now ?? (() => Date.now());
  const newId = options.newId ?? (() => crypto.randomUUID());
  const sleep = options.sleep ?? realSleep;
  const firstWordLimitMs = options.firstWordLimitMs ?? DEVICE_FIRST_WORD_LIMIT_MS;
  const random = options.random ?? Math.random;
  const retry = options.limits?.retry === false ? false : (options.limits?.retry ?? DEFAULT_RETRY);
  const bucketConfig = options.limits?.buckets === false ? {} : (options.limits?.buckets ?? DEFAULT_BUCKETS);
  const pacer = options.pacing ? createPacer(options.pacing, { now, sleep }) : undefined;
  const buckets = new Map<ModelClass, TokenBucket>();
  const bucketFor = (modelClass: ModelClass): TokenBucket | undefined => {
    const config = bucketConfig[modelClass];
    if (!config) return undefined;
    let bucket = buckets.get(modelClass);
    if (!bucket) buckets.set(modelClass, (bucket = createTokenBucket(config, { now, sleep })));
    return bucket;
  };

  const spec = (task: Task): TaskSpec => ({
    kind: task.kind,
    needs: deriveNeeds(task),
    privacy: task.privacy,
    urgency: task.urgency,
    chunkable: task.chunkable,
    escalation: task.escalation,
    queueIfOffline: task.queueIfOffline,
    scope: task.scope,
    mode: task.mode,
    cloudTier: task.cloudTier,
    inputTokensEst: task.inputTokensEst ?? estimateTokens([...task.parts, ...runBefore(task.codeChecks).parts], task.system, task.history),
  });

  const plan = (task: Task) => route(spec(task), options.env());

  /** The output limit for a run: the task's own, else the kind's default; on the device never above the kind's ceiling. */
  function outputLimit(task: Task, decision: Extract<Decision, { action: "run" }>): number | undefined {
    const profile = effectiveProfile(task.kind, options.env());
    const ceiling = decision.target === "device" && profile.start === "device" ? profile.deviceOutputTokens : undefined;
    const asked = (decision.target === "cloud" ? task.cloudMaxOutputTokens : undefined) ?? task.maxOutputTokens ?? ceiling;
    return asked !== undefined && ceiling !== undefined ? Math.min(asked, ceiling) : asked;
  }

  /** What the task needed from the cloud, including what its kind implies, for the trace. */
  const tracedNeeds = (task: Task): CloudNeed[] => {
    const needs = deriveNeeds(task);
    return effectiveProfile(task.kind, options.env()).start === "cloud" && !needs.includes("cloud-first") ? [...needs, "cloud-first"] : needs;
  };

  const canEscalate = (task: Task, reason: EscalationReason) => escalationDecision(spec(task), options.env(), reason);

  /** Thrown inside `execute` when a device run passes its time limit with no first word. */
  class NoFirstWord extends Error {}

  async function execute(
    task: Task,
    decision: Extract<Decision, { action: "run" }>,
    onChunk?: (text: string) => void,
    /** The decision this run replaces, when it is an escalation: the trace then shows the device as planned and the cloud as the result. */
    movedFrom?: Extract<Decision, { action: "run" }>,
  ): Promise<DoneResult> {
    const taskId = newId();
    const startedAt = now();
    let firstChunkMs: number | null = null;
    const before = runBefore(task.codeChecks);
    const request: GenerateRequest = {
      mode: decision.mode,
      modelClass: decision.modelClass,
      system: task.system,
      parts: before.parts.length > 0 ? [...task.parts, ...before.parts] : task.parts,
      history: task.history,
      schema: task.schema,
      functions: task.functions,
      codeExecution: task.codeExecution,
      searchGrounding: task.searchGrounding,
      urlContext: task.urlContext,
      speech: task.speech,
      // The kind's profile gives the defaults, and its output ceiling holds on the device.
      maxOutputTokens: outputLimit(task, decision),
      sampling: task.sampling ?? profileOf(task.kind).sampling,
      signal: task.signal,
    };
    // A device run that could still move to the cloud is watched: no first word in time means it moves.
    const watched = decision.target === "device" && canEscalate(task, "no-first-word").escalate;
    // A structured answer can take long to start on a slow device, so it gets more time before it counts as stuck.
    const limitMs = task.schema ? firstWordLimitMs * 3 : firstWordLimitMs;
    let abandoned = false;
    let waitedMs = 0;
    const bucket = bucketFor(decision.modelClass);
    // Each attempt takes a token from the class's bucket.
    const paced = async () => {
      if (task.signal?.aborted) throw abortError();
      await bucket?.acquire(task.signal);
      // Cloud calls share the pacing limiter; what the learner is waiting for goes first.
      const release =
        pacer && decision.target === "cloud"
          ? await pacer.acquire({
              priority: task.urgency ?? effectiveProfile(task.kind, options.env()).urgency,
              signal: task.signal,
              onWait: (wait) => task.onWait?.(wait ? { reason: "pacing", ...(wait.delayMs !== undefined ? { delayMs: wait.delayMs } : {}) } : undefined),
            })
          : undefined;
      try {
        return await attemptOnce();
      } finally {
        release?.();
      }
    };
    const attemptOnce = async () => {
      const onText = (chunk: string) => {
        // Text from a device attempt that was given up on must never reach the screen next to the cloud answer.
        if (abandoned) return;
        if (firstChunkMs === null) firstChunkMs = now() - startedAt;
        onChunk?.(chunk);
      };
      if (!watched) return options.adapter.generate(request, onText);
      const attempt = new AbortController();
      const stopWith = () => attempt.abort();
      task.signal?.addEventListener("abort", stopWith, { once: true });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          if (firstChunkMs !== null) return;
          abandoned = true;
          attempt.abort();
          reject(new NoFirstWord());
        }, limitMs);
      });
      try {
        return await Promise.race([options.adapter.generate({ ...request, signal: attempt.signal }, onText), late]);
      } finally {
        clearTimeout(timer);
        task.signal?.removeEventListener("abort", stopWith);
      }
    };
    // A retry after text has reached the user would show that text twice, so none is attempted then.
    let outcome: { value: GenerateResult; attempts: number };
    try {
      // Only cloud calls are retried: a device run has no busy server to wait out. Time spent waiting is kept for the trace.
      outcome = retry && decision.target === "cloud"
        ? await withRetry(paced, {
            retry,
            random,
            sleep,
            now,
            signal: task.signal,
            canRetry: () => firstChunkMs === null,
            onRetry: ({ delayMs }) => {
              waitedMs += delayMs;
              task.onWait?.({ reason: "retry", delayMs });
            },
          })
        : { value: await paced(), attempts: 1 };
    } catch (error) {
      if (!(error instanceof NoFirstWord)) throw error;
      const moved = canEscalate(task, "no-first-word");
      if (!moved.escalate) throw error;
      return execute(task, moved.decision, onChunk, decision);
    }
    const { value: result, attempts } = outcome;
    const codeChecks: CodeCheck[] = [...before.checks, ...runAfter(task.codeChecks, result.text)];
    const trace: Trace = {
      taskId,
      kind: task.kind,
      target: result.source,
      plannedTarget: (movedFrom ?? decision).target,
      mode: decision.mode,
      modelClass: decision.modelClass,
      reason: decision.reason,
      chunked: decision.chunked,
      fellBack: result.source !== (movedFrom ?? decision).target,
      startedAt,
      firstChunkMs,
      latencyMs: now() - startedAt,
      inTokensEst: result.inTokens ?? spec(task).inputTokensEst,
      outTokensEst: result.outTokens ?? estimateTextTokens(result.text),
      attempts,
      ...(attempts > 1 ? { retries: { count: attempts - 1, waitedMs } } : {}),
      ...(task.cloudTier && decision.modelClass === "cloudFast" ? { cloudTier: task.cloudTier } : {}),
      tokensEstimated: result.inTokens === undefined || result.outTokens === undefined,
      ...(result.source === "device" && result.sampling ? { sampling: result.sampling } : {}),
      ...(tracedNeeds(task).length > 0 ? { needs: tracedNeeds(task) } : {}),
      ...(startFor(task.kind, options.env()).source ? { startOverride: startFor(task.kind, options.env()).source } : {}),
      ...(codeChecks.length > 0 ? { codeChecks } : {}),
      ...(options.env().context && options.env().context !== "window" ? { context: options.env().context } : {}),
      ...(task.scopeTrace ? { scope: task.scopeTrace } : {}),
    };
    options.onTrace?.(trace);
    const done: DoneResult = {
      status: "done",
      text: result.text,
      trace,
      usage: {
        inTokens: trace.inTokensEst,
        outTokens: trace.outTokensEst,
        estimated: trace.tokensEstimated === true,
        ...(result.thoughtTokens !== undefined ? { thoughtTokens: result.thoughtTokens } : {}),
        ...(result.totalTokens !== undefined ? { totalTokens: result.totalTokens } : {}),
      },
      ...(result.functionCalls?.length ? { functionCalls: result.functionCalls } : {}),
      ...(result.groundingSources?.length ? { groundingSources: result.groundingSources } : {}),
      ...(result.groundingSupports?.length ? { groundingSupports: result.groundingSupports } : {}),
      ...(result.searchEntryPoint ? { searchEntryPoint: result.searchEntryPoint } : {}),
      ...(result.codeExecutions?.length ? { codeExecutions: result.codeExecutions } : {}),
      ...(result.audio ? { audio: result.audio } : {}),
      ...(codeChecks.length > 0 ? { codeChecks } : {}),
      ...(options.env().context && options.env().context !== "window" ? { context: options.env().context } : {}),
      ...(task.scopeTrace ? { scope: task.scopeTrace } : {}),
    };
    return done;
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

  let draining: Promise<number> | undefined;

  async function drainOnce(): Promise<number> {
    let completed = 0;
    for (const job of await queue.all()) {
      // The list was read before earlier jobs ran. A job cancelled meanwhile must not run.
      if (!(await queue.all()).some((queued) => queued.id === job.id)) continue;
      const decision = plan(job.task);
      if (decision.action !== "run") continue; // still offline or over the limit: leave it queued
      const result = await execute(job.task, decision);
      await queue.remove(job.id);
      try {
        options.onJobDone?.(job, result);
      } catch {
        // A screen's listener failing must not stop the rest of the queue.
      }
      completed += 1;
    }
    return completed;
  }

  // Two overlapping drains (a reconnect event firing twice) would run every job twice, so they share one pass.
  function drain(): Promise<number> {
    draining ??= drainOnce().finally(() => {
      draining = undefined;
    });
    return draining;
  }

  async function cancel(jobId: string): Promise<boolean> {
    const present = (await queue.all()).some((job) => job.id === jobId);
    if (present) await queue.remove(jobId);
    return present;
  }

  return { plan, canEscalate, run, drain, cancel, queued: async () => (await queue.all()).length };
}
