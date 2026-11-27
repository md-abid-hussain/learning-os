import type { CodeCheck } from "./codeChecks";
import type { EscalationReason } from "./policy";

/** The four inference modes of the Firebase AI Logic hybrid SDK. */
export type InferenceMode = "PREFER_ON_DEVICE" | "ONLY_ON_DEVICE" | "PREFER_IN_CLOUD" | "ONLY_IN_CLOUD";

export type RunTarget = "device" | "cloud";

/**
 * How the on-device model picks each next word. "most-predictable" is greedy sampling (temperature 0, top-K 1) and is what
 * lets Chrome's newer on-device model decode faster; "balanced" is Chrome's default. The cloud ignores it.
 */
export type SamplingMode = "most-predictable" | "balanced";
export type Platform = "web" | "android";

/** Which pre-built model instance a request uses. Model names come from Remote Config. */
export type ModelClass = "device" | "cloudFast" | "cloudSmart" | "cloudDeep" | "cloudTools" | "tts";

export type TaskKind =
  | "explain"
  | "grade"
  /** Reading a handwritten answer from an image into lines of text (the marking that follows is a plain `grade`). */
  | "grade.ink"
  | "hint"
  | "quiz"
  | "plan"
  | "classify"
  /** Putting a handful of search results in the order that best answers a question (the search itself is plain code). */
  | "rerank"
  | "cleanup"
  /** Speech to text for dictation: the recording goes to the cloud, which is the only place that takes audio. */
  | "transcribe"
  /** Live dictation: a few seconds of speech at a time, transcribed while the learner is still speaking, so words appear in the box. Cloud only. */
  | "live.transcribe"
  /** Checking a learner's own-words explanation of a concept against the pack's key points. */
  | "teachback"
  | "solve"
  | "chat"
  | "research"
  | "pack.outline"
  | "pack.section"
  | "pack.diagram"
  | "pack.verify"
  /** One small step of a pack built on the device from short notes. */
  | "pack.quick"
  /** Writing the script of an audio lesson from a section of a pack: prose for one voice, or a short talk between two teachers. */
  | "audio.script"
  /** Speaking a script aloud with the text-to-speech model. Cloud only: nothing else can make audio. */
  | "speak"
  | "agent"
  /** Omnibar routing: rules first, then a device classify (alias of `classify`, at most 16 output tokens). */
  | "intent"
  /** A syllabus (pasted text, PDF or photo) into a `Course` draft. */
  | "syllabus.parse"
  /** A course's units and prerequisites as a `flow` visual block. */
  | "course.roadmap"
  /** Google Search grounding. Cloud only. */
  | "web.search"
  /** URL context: read one or more URLs. Cloud only. */
  | "web.fetch"
  /** A 3-line digest, key terms and suggested units for a source. */
  | "source.digest"
  /** Reading the text of a page picture (a photo, or a scanned PDF page) when a source is added to the library. */
  | "source.read"
  /** One tutor chat turn (see `planContext`). */
  | "tutor.turn"
  /** The rolling summary of a long thread; background. */
  | "tutor.summarize"
  /** The Live API voice session. Cloud only. */
  | "tutor.live"
  /** One schema-constrained visual block. */
  | "visual.block"
  /** Flashcards from any text, answer or passage. */
  | "cards.make"
  /** A two-voice audio overview script (then `speak`). */
  | "audio.overview"
  /** Home suggestions; background, skipped when the device is not ready. */
  | "suggest"
  /** A line-by-line explanation of a code block. */
  | "code.explain"
  | "probe"
  /** A tiny on-device run that loads the model into memory before the first real answer. Never shown or counted. */
  | "warmup";

/** Capabilities the on-device model does not have; any of them forces the cloud. */
export type CloudNeed =
  | "tools.search"
  | "tools.code"
  | "tools.functions"
  | "chat"
  | "pdf"
  | "audio"
  /** The answer is audio made by the text-to-speech model. */
  | "speech"
  | "video"
  | "long-output"
  /** Google Search grounding (`googleSearch` tool): sources and `groundingSupports` come back. */
  | "grounding"
  /** URL context (`urlContext` tool). */
  | "url-context"
  /** The Live API (voice session). */
  | "live"
  /** The prompt carries the whole course or the pinned sources, which only a long-context cloud model takes. */
  | "whole-context"
  /** The text is in a language the on-device model does not answer in (it answers in English only at launch). */
  | "non-english"
  /** The learner asked for the cloud, for example to check a grade the device was unsure of. */
  | "learner-chose-cloud"
  /** The kind of task is cloud-only by the handoff policy (see `TASK_PROFILES`). Added by the Kernel, never by a screen. */
  | "cloud-first"
  /** The deepest (and slowest) cloud model, for hard problems and pack builds in deep mode. */
  | "deep";

export interface TaskSpec {
  kind: TaskKind;
  /** Estimated input tokens (text plus images). */
  inputTokensEst: number;
  needs?: CloudNeed[];
  /** `device-only` keeps the input on the device whatever happens. */
  privacy?: "device-only" | "any";
  urgency?: "interactive" | "background";
  /** Can the input be split and processed piece by piece on the device? Defaults to the kind's profile. */
  chunkable?: boolean;
  /** Set by the Kernel when it re-runs a task in the cloud for this reason. */
  escalation?: EscalationReason;
  /** Default true: cloud work requested offline waits in the queue. */
  queueIfOffline?: boolean;
  /** What the task reads from the learner's material: how many tokens, and whether it is picked passages or the whole scope. */
  scope?: { tokens: number; kind: "passages" | "whole" };
  /**
   * "fast" asks for the fast cloud model (flash-lite) in place of the smart or deep one: a last resort when the bigger
   * model stayed busy, or for a quick Google Search or URL context read. It never changes where a task runs, only which cloud
   * model; function calling, code execution and speech keep their own.
   */
  cloudTier?: "fast";
  /** A label for the tutor's mode. Routing stays in the profile; the planner and the trace read it. */
  mode?: TutorMode;
}

export type TutorMode = "guide" | "explain" | "quiz" | "check";

/** Where code runs: a page (including an extension's side panel), a worker, or an extension's service worker. */
export type ExecContext = "window" | "worker" | "extension";

/** The Route sheet's choice: leave it to the Kernel, prefer this device, or prefer the cloud. */
export type RoutePref = "auto" | "device" | "cloud";

export type DeviceState = "ready" | "downloading" | "unavailable";

export interface Env {
  platform: Platform;
  online: boolean;
  device: DeviceState;
  /** Measured at onboarding. A slow device sends interactive work to the cloud when it can. */
  deviceSpeed: "fast" | "slow" | "unknown";
  /** Workspace policy: learner input must stay on the device. */
  policyDeviceOnly: boolean;
  /** Advisory limit applied by the app (there is no server to enforce it). */
  cloudBudgetExhausted: boolean;
  /**
   * Where this code runs. The on-device model is called from a window only (the Prompt API is not available in workers),
   * so in a `worker` or an `extension` service worker the device counts as unavailable. Absent means `window`.
   */
  context?: ExecContext;
  /** The Route sheet's choice. `cloud` and `device` are preferences, never breaking a hard limit. Absent means `auto`. */
  routePref?: RoutePref;
  /** Runtime switches over the policy table's start setting (see `resolveStarts`). Absent means the table decides. */
  starts?: Partial<Record<TaskKind, { start: "device" | "cloud"; source: "local" | "remote" }>>;
  /**
   * Kinds whose switch says "device" (see `pinnedToDevice`). A switch equal to the table's own start is not an override and is not
   * in `starts`, but it still means "keep this on the device": the slow-device rule does not send it to the cloud.
   */
  pinnedToDevice?: readonly TaskKind[];
}

/** Why a cloud call failed, in words a trace can carry: no message text and nothing from the request. */
export type CloudErrorClass = "auth" | "quota" | "server" | "network" | "busy" | "timeout" | "other";

export type RouteReason =
  | "needs-cloud-capability"
  | "policy-device-only"
  | "chunked-for-device"
  | "too-large-for-device"
  | "offline"
  | "cloud-limit-reached"
  | "device-too-slow"
  /** A runtime switch (this browser's, or Remote Config's) set this kind of task to start in the cloud. */
  | "set-to-cloud"
  | "local-model-ready"
  | "local-model-not-ready"
  | "no-local-model"
  /** Moved to the cloud: the structured answer was still invalid after the repair attempt. */
  | "escalated-invalid-output"
  /** Moved to the cloud: the device was unsure of its grade. */
  | "escalated-low-confidence"
  /** Moved to the cloud: the device had not produced a first word within its time limit. */
  | "escalated-no-first-word"
  /** Moved to the cloud: the device could not start a model session, twice. */
  | "escalated-device-start"
  /** Moved to the device: the cloud call failed (sign-in or App Check, quota, a server error, the network) and the device could answer. */
  | "cloud-failed";

export type RejectCode =
  | "NEEDS_LOCAL_MODEL"
  | "TOO_LARGE_FOR_DEVICE"
  | "CLOUD_LIMIT_REACHED"
  | "OFFLINE"
  | "NEEDS_CLOUD_BUT_DEVICE_ONLY";

export type Decision =
  | { action: "run"; target: RunTarget; mode: InferenceMode; modelClass: ModelClass; reason: RouteReason; chunked: boolean }
  | { action: "queue"; reason: RouteReason }
  | { action: "reject"; code: RejectCode; reason: RouteReason };

/** Files the cloud models read directly: PDF and audio. The on-device model cannot take them. */
export type FileMimeType = "application/pdf" | `audio/${string}`;

export type Part =
  | { type: "text"; text: string }
  | { type: "image"; mimeType: "image/png" | "image/jpeg"; base64: string }
  | { type: "file"; mimeType: FileMimeType; base64: string }
  /** A function call the model made (appears in history). */
  | { type: "functionCall"; name: string; args: Record<string, unknown>; id?: string; thoughtSignature?: string }
  /** The result of a function call, sent back to the model. */
  | { type: "functionResponse"; name: string; response: Record<string, unknown>; id?: string };

/** One earlier turn of a conversation. Multi-turn input is cloud-only. */
export interface Turn {
  role: "user" | "model";
  parts: Part[];
}

/** A local function the model may ask to have called. `parameters` is a standard JSON Schema object (what Zod produces); the adapter sends it as `parametersJsonSchema`. */
export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface FunctionCall {
  name: string;
  args: Record<string, unknown>;
  id?: string;
  /**
   * An opaque token the model attaches to a call so it can pick up its own reasoning on the next turn. It must be sent back
   * unchanged on the same call in the history, or the cloud models that use it refuse the turn.
   */
  thoughtSignature?: string;
}

export interface GroundingSource {
  uri: string;
  title?: string;
}

/** A stretch of a grounded answer and the sources that back it: `end` is a UTF-8 byte offset into the answer text, `sources` index `groundingSources`. */
export interface GroundingSupport {
  end: number;
  sources: number[];
}

/** One run of the model's sandboxed code-execution tool. The Kernel never runs model code itself. */
export interface CodeExecutionResult {
  code: string;
  output: string;
  outcome: "ok" | "error" | "timeout";
}

/** Which voices speak a text-to-speech request: one, or two named speakers whose names label the lines of the script. */
export interface SpeechSpec {
  voices: { speaker?: string; voice: string }[];
  /** BCP-47 language of the text, for example "en-US". */
  languageCode?: string;
}

/** Audio the model made: raw 16-bit PCM or a WAV file, as the SDK returned it. */
export interface AudioOutput {
  mimeType: string;
  base64: string;
}

/** "low": for tasks that write long text from material they are given and need no reasoning. Unset: the model decides. ("minimal" is not offered: gemini-4-hydrogen rejects it with a 400.) */
export type ThinkingEffort = "low";

export interface GenerateRequest {
  mode: InferenceMode;
  modelClass: ModelClass;
  system?: string;
  /** The new user message. Earlier turns go in `history`. */
  parts: Part[];
  history?: Turn[];
  /** JSON schema for structured output, in the SDK's own schema format. */
  schema?: unknown;
  /** Local functions the model may call (cloud only). */
  functions?: FunctionDeclaration[];
  /** Let the model run code in Google's sandbox (cloud only). */
  codeExecution?: boolean;
  /** Let the model ground the answer in Google Search (cloud only). */
  searchGrounding?: boolean;
  /** Let the model read URLs (cloud only). */
  urlContext?: boolean;
  maxOutputTokens?: number;
  /** How hard the cloud model may think before it answers (cloud only; the device has no such setting). */
  thinking?: ThinkingEffort;
  /** Set for a text-to-speech request (model class `tts`). */
  speech?: SpeechSpec;
  /** On-device sampling. Chosen by the Kernel (default "most-predictable"). */
  sampling?: SamplingMode;
  signal?: AbortSignal;
}

export interface GenerateResult {
  text: string;
  /** Where the SDK actually ran the request. */
  source: RunTarget;
  inTokens?: number;
  outTokens?: number;
  /** Tokens the model spent thinking, when the SDK reports them. */
  thoughtTokens?: number;
  /** Set when the adapter had to leave the requested thinking level out (the model rejected it). */
  thinkingDropped?: boolean;
  totalTokens?: number;
  /** The sampling mode the on-device session actually used; absent for cloud runs. */
  sampling?: SamplingMode;
  functionCalls?: FunctionCall[];
  groundingSources?: GroundingSource[];
  groundingSupports?: GroundingSupport[];
  /** Google's "Search suggestions" HTML for a grounded answer. It must be shown as given, next to the answer (Google Search grounding terms). */
  searchEntryPoint?: string;
  codeExecutions?: CodeExecutionResult[];
  /** The speech a text-to-speech request produced. */
  audio?: AudioOutput;
}

/** The only place model SDK calls are made. Tests use a fake. */
export interface ModelAdapter {
  generate(req: GenerateRequest, onChunk?: (text: string) => void): Promise<GenerateResult>;
}

export interface Trace {
  taskId: string;
  kind: TaskKind;
  target: RunTarget;
  plannedTarget: RunTarget;
  mode: InferenceMode;
  modelClass: ModelClass;
  reason: RouteReason;
  chunked: boolean;
  fellBack: boolean;
  startedAt: number;
  firstChunkMs: number | null;
  latencyMs: number;
  inTokensEst: number;
  outTokensEst: number;
  /** Set when the task asked for the fast cloud model because the bigger one stayed busy ("answered on the fast model"). */
  cloudTier?: "fast";
  /** Model calls made for this task (more than one after a retry on 429 or 503). */
  attempts?: number;
  /** Set when the cloud call was retried after a busy or failing server: how many retries, and how long the Kernel waited between them. */
  retries?: { count: number; waitedMs: number };
  /** Set when a cloud call failed and the device answered instead: what kind of failure it was. */
  cloudError?: CloudErrorClass;
  /** The thinking level the cloud model was held to, when one was applied. */
  thinking?: ThinkingEffort;
  /** Tokens the cloud model spent thinking, when the SDK reported them. */
  thoughtTokens?: number;
  /** True when the SDK reported no token counts and the numbers above are the Kernel's own estimate. */
  tokensEstimated?: boolean;
  /** Sampling mode of an on-device run, as the session actually used it. */
  sampling?: SamplingMode;
  /** What the task needed from the cloud, so the wording can say "needed a PDF" rather than "needed a cloud feature". */
  needs?: CloudNeed[];
  /** Who set where this kind starts, when a runtime switch (this browser's, or Remote Config's) did and the table did not. */
  startOverride?: "local" | "remote";
  /** What the Kernel worked out in plain code around the model run (sums, unit conversions, the passage picked), for the "checked in code" line. */
  codeChecks?: CodeCheck[];
  /** Where the Kernel ran (window, worker or extension). Absent for a window. */
  context?: ExecContext;
  /** What the task read from the learner's material ("used 6 passages"), when the task said. */
  scope?: { passageIds?: string[]; sourceIds?: string[]; tokens?: number; kind: "passages" | "whole" };
}
