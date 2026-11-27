import { runAfter, runBefore, type CodeCheck, type CodeChecksSpec } from "./codeChecks";
import { createPacer, type PacingConfig } from "./pacing";
import { estimateTextTokens, estimateTokens } from "./limits";
import {
  DAILY_QUOTA,
  RateLimitedError,
  abortError,
  classifyCloudError,
  CloudTimeout,
  CLOUD_FIRST_WORD_LIMIT_MS,
  FALLBACK_RETRY,
  isAbortError,
  isRetryable,
  createTokenBucket,
  realSleep,
  sanitizeBuckets,
  sanitizeRetry,
  withRetry,
  type BucketConfig,
  type RetryOptions,
  type Sleep,
  type TokenBucket,
} from "./ratelimit";
import { DEVICE_FIRST_WORD_LIMIT_MS, escalationDecision, profileOf, type EscalationDecision, type EscalationReason } from "./policy";
import { effectiveProfile, startFor } from "./overrides";
import { DEVICE_SESSION_RETRY_MS, DeviceSessionError, isDeviceSessionError } from "./deviceSession";
import { route } from "./router";
import type {
  CloudNeed,
  CodeExecutionResult,
  Decision,
  Env,
  FunctionCall,
  FunctionDeclaration,
  GenerateRequest,
  CloudErrorClass,
  TaskKind,
  ThinkingEffort,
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

/** Why a cloud call is waiting, and for how long when that is known. "fallback": the cloud call failed and the device is answering instead. */
export interface TaskWait {
  reason: "pacing" | "retry" | "fallback";
  delayMs?: number;
  /** For a pacing wait: the per-minute limit, the learner's own calls going first, or taking turns with other builds (see `PacingWait`). */
  cause?: "rate" | "interactive" | "shared";
  /** How many calls (interactive) or other builds (shared) are ahead. */
  ahead?: number;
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
  /** Cap the cloud model's thinking for a task that writes long text from given material: thinking counts against the output limit, and a long script can spend all of it before the first word (MAX_TOKENS). Cloud only. */
  thinking?: ThinkingEffort;
  /** A higher limit for a run in the cloud, where the model spends part of the limit on thinking before the answer (a JSON answer cut off midway fails as INVALID_JSON). The device keeps `maxOutputTokens`. */
  cloudMaxOutputTokens?: number;
  /**
   * Told when this task's cloud call is waiting for the cloud: queued behind the pacing limiter, or backing off after a
   * busy answer. Called again with `undefined` when the wait is over. Runtime only: it is not kept with a queued task.
   */
  onWait?: (wait: TaskWait | undefined) => void;
  /** Background calls with the same group (one build) take turns with other groups for cloud slots. Runtime only. */
  pacingGroup?: string;
  /** Speak the text with these voices (cloud only; implies "speech"). Used by the `speak` kind. */
  speech?: SpeechSpec;
  /** On-device sampling. Default "most-predictable" for every kind of task; ask for "balanced" when variety matters. */
  sampling?: SamplingMode;
  /** A warm-up of another kind of task: routed as that kind and given its output limit, so the model instance it warms is the one that task will use. */
  warmFor?: TaskKind;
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
  /** Failed drain attempts so far. A job that keeps failing is dropped after `maxDrainAttempts`, so one bad job cannot block the rest for ever. */
  attempts?: number;
  /** When a drain took this job to run it. While the lease is fresh no other drain (another tab) runs it; a drain that died leaves a lease that runs out. */
  claimedAt?: number;
  /** Who holds the claim (the app passes its tab id), so a claim whose holder is gone can be taken back before the lease runs out. */
  claimedBy?: string;
  /** Failures that said nothing about the job (offline, a busy server). Capped, so a job that always fails the same way is not retried for ever. */
  transientFailures?: number;
}

/** After this many failures that blame the connection or the server, the next one counts as an attempt. */
export const MAX_TRANSIENT_FAILURES = 20;

/** Storage for work waiting for a connection. */
export interface JobQueue {
  /** Add a job, or replace the one with this id. */
  add(job: QueuedJob): Promise<void>;
  all(): Promise<QueuedJob[]>;
  remove(id: string): Promise<void>;
  /**
   * Take a job to run it, atomically where the store can: resolves with the job (marked claimed) when it is stored and
   * not under a fresh claim, else undefined. Without it the Kernel reads, checks and writes, which two tabs without a
   * Web Lock could interleave.
   */
  claim?(id: string, now: number, leaseMs: number, by?: string): Promise<QueuedJob | undefined>;
  /** Give a claimed job back with a new failure count. Does nothing when the job is gone (cancelled meanwhile). */
  release?(id: string, attempts: number, transientFailures?: number): Promise<void>;
}

/** How long a claim holds a job before another drain may take it (a drain that died mid-run). */
export const CLAIM_LEASE_MS = 5 * 60_000;
/** Failed attempts after which a waiting job is dropped. */
export const MAX_DRAIN_ATTEMPTS = 3;
/** A queued job's cloud call is cut off after this long, so a hung call cannot hold the drain (and the tab lock) for ever. */
export const DRAIN_JOB_TIMEOUT_MS = 3 * 60_000;

export function memoryQueue(): JobQueue {
  const jobs = new Map<string, QueuedJob>();
  return {
    add: async (job) => void jobs.set(job.id, job),
    all: async () => [...jobs.values()],
    remove: async (id) => void jobs.delete(id),
    claim: async (id, now, leaseMs, by) => {
      const job = jobs.get(id);
      if (!job || (job.claimedAt !== undefined && now - job.claimedAt < leaseMs)) return undefined;
      const claimed = { ...job, claimedAt: now, claimedBy: by };
      jobs.set(id, claimed);
      return claimed;
    },
    release: async (id, attempts, transientFailures) => {
      const job = jobs.get(id);
      if (job) jobs.set(id, { ...job, attempts, ...(transientFailures !== undefined ? { transientFailures } : {}), claimedAt: undefined, claimedBy: undefined });
    },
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
  /**
   * How long a cloud call may go without a first word before it counts as failed, for a task that could run on the device
   * instead. Defaults to `CLOUD_FIRST_WORD_LIMIT_MS`.
   */
  cloudFirstWordLimitMs?: number;
  /** Called when a waiting job is dropped after failing `maxDrainAttempts` times, so its screen can say so. */
  onJobFailed?: (job: QueuedJob, error: unknown) => void;
  maxDrainAttempts?: number;
  claimLeaseMs?: number;
  /** Names this drain's claims (the app's tab id). */
  claimant?: string;
  /** Longest one waiting job may run in a drain. */
  jobTimeoutMs?: number;
}

export interface DrainOptions {
  /**
   * False once the person who started the drain is no longer the one signed in. Checked before every step: a stale drain
   * stops, and touches neither the queue nor the screens, so one person's results never reach the next.
   */
  isCurrent?: () => boolean;
}

export interface Kernel {
  /** What would happen to this task right now, without running it. */
  plan(task: Task): Decision;
  /** Whether a task may move to the cloud for this reason right now, by the handoff policy: never offline or under a device-only policy. */
  canEscalate(task: Task, reason: EscalationReason): EscalationDecision;
  run(task: Task, onChunk?: (text: string) => void): Promise<RunResult>;
  /** Run everything that was queued while offline. Returns the number completed. */
  drain(options?: DrainOptions): Promise<number>;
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
  const cloudFirstWordLimitMs = options.cloudFirstWordLimitMs ?? CLOUD_FIRST_WORD_LIMIT_MS;
  const random = options.random ?? Math.random;
  const retry = options.limits?.retry === false ? false : sanitizeRetry(options.limits?.retry);
  const bucketConfig = options.limits?.buckets === false ? {} : sanitizeBuckets(options.limits?.buckets);
  const maxDrainAttempts = Math.max(1, Math.floor(options.maxDrainAttempts ?? MAX_DRAIN_ATTEMPTS));
  const claimLeaseMs = options.claimLeaseMs ?? CLAIM_LEASE_MS;
  const jobTimeoutMs = options.jobTimeoutMs ?? DRAIN_JOB_TIMEOUT_MS;
  // A lease shorter than the longest run would let a second tab take a job that is still running.
  if (claimLeaseMs <= jobTimeoutMs) throw new RangeError("claimLeaseMs must be longer than jobTimeoutMs");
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

  /**
   * Where a task whose cloud call failed can run instead: the device, once, and only when the ordinary rules would run it
   * there if the cloud were out of reach (the same rule that runs a cloud-switched kind on the device offline). A kind the
   * device cannot do, a task whose needs force the cloud, or a device that is not ready gets none. The result is a device
   * run, which is never moved back: no loop.
   */
  function deviceInstead(task: Task, failed: Extract<Decision, { action: "run" }>): Extract<Decision, { action: "run" }> | null {
    if (failed.target !== "cloud") return null;
    const offline = route(spec(task), { ...options.env(), online: false });
    if (offline.action !== "run" || offline.target !== "device") return null;
    return { ...offline, reason: "cloud-failed" };
  }

  /** The output limit for a run: the task's own, else the kind's default; on the device never above the kind's ceiling. */
  function outputLimit(task: Task, decision: Extract<Decision, { action: "run" }>): number | undefined {
    const profile = effectiveProfile(task.warmFor ?? task.kind, options.env());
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
    /** A drain for a person who has since gone passes this, so the run is not counted as the next person's. */
    reportable: () => boolean = () => true,
    /** Set when this run is the device answering after a cloud failure: what the cloud failed with. */
    cloudError?: CloudErrorClass,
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
      // Also on a device-first hybrid run: the SDK may fall back to the cloud by itself, and that leg needs the cap too. The device leg ignores it.
      ...(decision.mode !== "ONLY_ON_DEVICE" && task.thinking ? { thinking: task.thinking } : {}),
      sampling: task.sampling ?? profileOf(task.kind).sampling,
      signal: task.signal,
    };
    // A device run that could still move to the cloud is watched: no first word in time means it moves.
    const watched = decision.target === "device" && canEscalate(task, "no-first-word").escalate;
    // A structured answer can take long to start on a slow device, so it gets more time before it counts as stuck.
    const limitMs = task.schema ? firstWordLimitMs * 3 : firstWordLimitMs;
    // A cloud call the Kernel could answer on the device instead is not waited on for ever or retried for long: a call that
    // gives no first word in time counts as failed, and the retry wait is short, so the device fallback comes while the learner is still here.
    const fallbackReady = decision.target === "cloud" && movedFrom === undefined && (task.escalation === undefined || decision.reason === "device-too-slow") && deviceInstead(task, decision) !== null;
    // The same limit for a structured answer: the adapter streams it, so its first word comes as early as any (measured on the cloud: about 1.2 s).
    const cloudLimitMs = cloudFirstWordLimitMs;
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
              ...(task.pacingGroup ? { group: task.pacingGroup } : {}),
              onWait: (wait) =>
                task.onWait?.(wait ? { reason: "pacing", ...(wait.delayMs !== undefined ? { delayMs: wait.delayMs } : {}), ...(wait.cause ? { cause: wait.cause } : {}), ...(wait.ahead !== undefined ? { ahead: wait.ahead } : {}) } : undefined),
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
      if (!watched && !fallbackReady) return options.adapter.generate(request, onText);
      const attempt = new AbortController();
      const stopWith = () => attempt.abort();
      task.signal?.addEventListener("abort", stopWith, { once: true });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          if (firstChunkMs !== null) return;
          abandoned = true;
          attempt.abort();
          reject(watched ? new NoFirstWord() : new CloudTimeout());
        }, watched ? limitMs : cloudLimitMs);
      });
      try {
        return await Promise.race([options.adapter.generate({ ...request, signal: attempt.signal }, onText), late]);
      } finally {
        clearTimeout(timer);
        task.signal?.removeEventListener("abort", stopWith);
      }
    };
    // The device may fail to start a session when it is busy; one short wait and one more try, and only before any text has reached the user.
    const pacedWithSessionRetry = async () => {
      try {
        return await paced();
      } catch (error) {
        if (!isDeviceSessionError(error) || firstChunkMs !== null || task.signal?.aborted) throw error;
        await sleep(DEVICE_SESSION_RETRY_MS, task.signal);
        try {
          return await paced();
        } catch (again) {
          // Text that reached the person on the second try is theirs to keep: the error then stays what it was and nothing is moved.
          throw isDeviceSessionError(again) && firstChunkMs === null ? new DeviceSessionError({ cause: again }) : again;
        }
      }
    };
    // A retry after text has reached the user would show that text twice, so none is attempted then.
    let outcome: { value: GenerateResult; attempts: number };
    try {
      // Only cloud calls are retried: a device run has no busy server to wait out. Time spent waiting is kept for the trace.
      outcome = retry && decision.target === "cloud"
        ? await withRetry(paced, {
            retry: fallbackReady ? { ...retry, maxAttempts: Math.min(retry.maxAttempts, FALLBACK_RETRY.maxAttempts), capMs: Math.min(retry.capMs, FALLBACK_RETRY.capMs) } : retry,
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
        : { value: decision.target === "device" ? await pacedWithSessionRetry() : await paced(), attempts: 1 };
    } catch (error) {
      if (error instanceof DeviceSessionError && decision.target === "device" && movedFrom === undefined) {
        // The device could not start, even after the retry. Where the task may move (online, within the allowance, not device-only)
        // it runs once in the cloud and the trace says why; otherwise the person gets the plain sentence.
        const moved = cloudError !== undefined ? { escalate: false as const } : canEscalate(task, "device-start-failed");
        if (!moved.escalate || task.signal?.aborted) throw error;
        return execute(task, moved.decision, onChunk, decision, reportable);
      }
      if (!(error instanceof NoFirstWord)) {
        // The cloud call failed for good (retries, if any, are used up): a device-capable task answers once on the device.
        const home = movedFrom === undefined && (task.escalation === undefined || decision.reason === "device-too-slow") && firstChunkMs === null && !task.signal?.aborted && !isAbortError(error) ? deviceInstead(task, decision) : null;
        if (!home) throw error;
        task.onWait?.({ reason: "fallback" });
        try {
          return await execute(task, home, onChunk, decision, reportable, classifyCloudError(error));
        } catch (deviceError) {
          // Neither answered: the cloud's reason is the one to report, unless the learner stopped it.
          throw isAbortError(deviceError) ? deviceError : error;
        } finally {
          task.onWait?.(undefined);
        }
      }
      // A device answer that is itself the fallback after a cloud failure is never moved back: the cloud just failed.
      const moved = cloudError !== undefined ? { escalate: false as const } : canEscalate(task, "no-first-word");
      if (!moved.escalate) throw error;
      return execute(task, moved.decision, onChunk, decision, reportable);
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
      ...(cloudError ? { cloudError } : {}),
      ...(request.thinking && !result.thinkingDropped && result.source === "cloud" ? { thinking: request.thinking } : {}),
      ...(result.thoughtTokens !== undefined ? { thoughtTokens: result.thoughtTokens } : {}),
      ...(task.cloudTier && decision.modelClass === "cloudFast" ? { cloudTier: task.cloudTier } : {}),
      tokensEstimated: result.inTokens === undefined || result.outTokens === undefined,
      ...(result.source === "device" && result.sampling ? { sampling: result.sampling } : {}),
      ...(tracedNeeds(task).length > 0 ? { needs: tracedNeeds(task) } : {}),
      ...(startFor(task.kind, options.env()).source ? { startOverride: startFor(task.kind, options.env()).source } : {}),
      ...(codeChecks.length > 0 ? { codeChecks } : {}),
      ...(options.env().context && options.env().context !== "window" ? { context: options.env().context } : {}),
      ...(task.scopeTrace ? { scope: task.scopeTrace } : {}),
    };
    if (reportable()) options.onTrace?.(trace);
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
    // A warm-up of another kind is routed as that kind, so it lands on the same model instance; it stays a "warmup" in the trace.
    const decision = plan(task.warmFor ? { ...task, kind: task.warmFor } : task);
    if (decision.action === "reject") throw new KernelError(decision.code, decision);
    if (decision.action === "queue") {
      const job: QueuedJob = { id: newId(), task, queuedAt: now() };
      await queue.add(job);
      return { status: "queued", jobId: job.id, reason: decision.reason };
    }
    return execute(task, decision, onChunk);
  }

  let draining: { promise: Promise<number>; isCurrent: DrainOptions["isCurrent"] } | undefined;
  /** Waiting jobs that are running right now, so a cancel can stop the call instead of letting its answer arrive. */
  const running = new Map<string, AbortController>();

  /** Take a job to run it. Undefined: it is gone (cancelled, or another tab ran it) or another drain holds it. */
  async function claimJob(id: string): Promise<QueuedJob | undefined> {
    const t = now();
    if (queue.claim) return queue.claim(id, t, claimLeaseMs, options.claimant);
    const job = (await queue.all()).find((j) => j.id === id);
    if (!job || (job.claimedAt !== undefined && t - job.claimedAt < claimLeaseMs)) return undefined;
    const claimed = { ...job, claimedAt: t, claimedBy: options.claimant };
    await queue.add(claimed);
    return claimed;
  }

  async function releaseJob(job: QueuedJob, attempts: number, transientFailures = job.transientFailures): Promise<void> {
    if (queue.release) return queue.release(job.id, attempts, transientFailures);
    if ((await queue.all()).some((j) => j.id === job.id)) await queue.add({ ...job, attempts, transientFailures, claimedAt: undefined, claimedBy: undefined });
  }

  /** Run one waiting job with a deadline: the call is aborted on a cancel or on the deadline, so a hung call cannot hold the drain. */
  /** The call timed out in the drain: a job that hangs every time must not be kept for ever, so this one counts. */
  class DrainTimeout extends Error {}

  /**
   * A failure that says nothing about the job: offline, a dropped connection, a busy or failing server, a quota. It backs off
   * without spending one of the job's attempts, so a long offline stretch never costs a learner their queued work.
   */
  function isTransientFailure(error: unknown): boolean {
    if (error instanceof DrainTimeout) return false;
    if (!options.env().online) return true;
    if (error instanceof RateLimitedError) return true;
    return isRetryable(error) || DAILY_QUOTA.test(error instanceof Error ? error.message : String(error)) || (error instanceof KernelError && error.code === "OFFLINE");
  }

  async function runWaiting(job: QueuedJob, controller: AbortController, reportable: () => boolean): Promise<DoneResult> {
    const decision = plan(job.task);
    if (decision.action !== "run") throw new Error("not runnable");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new DrainTimeout(`Timed out after ${Math.round(jobTimeoutMs / 1000)}s`));
      }, jobTimeoutMs);
    });
    // The signal in a stored job was stripped (it belonged to a screen that is gone); this run has its own.
    const attempt = execute({ ...job.task, signal: controller.signal }, decision, undefined, undefined, reportable);
    attempt.catch(() => undefined); // a result that loses the race must not become an unhandled rejection
    try {
      return await Promise.race([attempt, deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  const stillQueued = async (id: string) => (await queue.all()).some((j) => j.id === id);

  /** A drain that stops because the person changed gives its claim back, so the job does not sit under a lease nobody is working. */
  async function abandon(job: QueuedJob, completed: number): Promise<number> {
    try {
      await releaseJob(job, job.attempts ?? 0);
    } catch {
      // Nothing to give back (the store is gone); the lease runs out by itself.
    }
    return completed;
  }

  async function drainOnce(drainOptions: DrainOptions): Promise<number> {
    const current = drainOptions.isCurrent ?? (() => true);
    let completed = 0;
    for (const listed of await queue.all()) {
      if (!current()) return completed;
      // Not runnable now (still offline, over the limit): leave it queued.
      if (plan(listed.task).action !== "run") continue;
      const job = await claimJob(listed.id);
      if (!job) continue; // cancelled meanwhile, run by another tab, or held by one
      if (!current()) return abandon(job, completed);
      const controller = new AbortController();
      running.set(job.id, controller);
      let result: DoneResult;
      try {
        result = await runWaiting(job, controller, current);
      } catch (error) {
        running.delete(job.id);
        if (!current()) return abandon(job, completed);
        // Cancelled while it ran: it is already gone from the queue.
        if (!(await stillQueued(job.id))) continue;
        // Transient: back off, keep the job, keep its count. Deterministic (a refusal, a bad request): it counts.
        const transient = isTransientFailure(error) && (job.transientFailures ?? 0) < MAX_TRANSIENT_FAILURES;
        const attempts = (job.attempts ?? 0) + (transient ? 0 : 1);
        const transientFailures = (job.transientFailures ?? 0) + (transient ? 1 : 0);
        if (!current()) return completed;
        if (attempts >= maxDrainAttempts) {
          await queue.remove(job.id);
          // The person may have changed during the write: the notice is theirs alone.
          if (!current()) return completed;
          try {
            options.onJobFailed?.(job, error);
          } catch {
            // A screen's listener failing must not stop the rest of the queue.
          }
        } else {
          await releaseJob(job, attempts, transientFailures);
        }
        continue; // one failing job never stops the others
      }
      running.delete(job.id);
      if (!current()) return abandon(job, completed);
      // Cancelled while it ran, even if the call ignored the abort: its answer is not wanted and is not delivered.
      if (!(await stillQueued(job.id))) continue;
      if (!current()) return completed;
      await queue.remove(job.id);
      if (!current()) return completed; // the person changed during the write: the answer is not theirs to receive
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
  // A drain for another person waits for the first to stop (it stops at its next step) and then runs.
  function drain(drainOptions: DrainOptions = {}): Promise<number> {
    if (draining && draining.isCurrent === drainOptions.isCurrent) return draining.promise;
    const before = draining?.promise.catch(() => 0) ?? Promise.resolve(0);
    const entry: NonNullable<typeof draining> = {
      isCurrent: drainOptions.isCurrent,
      promise: before.then(() => drainOnce(drainOptions)).finally(() => {
        if (draining === entry) draining = undefined;
      }),
    };
    draining = entry;
    return entry.promise;
  }

  async function cancel(jobId: string): Promise<boolean> {
    const present = (await queue.all()).some((job) => job.id === jobId);
    if (present) await queue.remove(jobId);
    // Running now: stop the call, so a cancelled job costs nothing more and its answer never arrives.
    running.get(jobId)?.abort();
    return present;
  }

  return { plan, canEscalate, run, drain, cancel, queued: async () => (await queue.all()).length };
}
