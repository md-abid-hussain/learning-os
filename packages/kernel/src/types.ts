/** The four inference modes of the Firebase AI Logic hybrid SDK. */
export type InferenceMode = "PREFER_ON_DEVICE" | "ONLY_ON_DEVICE" | "PREFER_IN_CLOUD" | "ONLY_IN_CLOUD";

export type RunTarget = "device" | "cloud";
export type Platform = "web" | "android";

/** Which pre-built model instance a request uses. Model names come from Remote Config. */
export type ModelClass = "device" | "cloudFast" | "cloudSmart" | "cloudTools";

export type TaskKind =
  | "explain"
  | "grade"
  | "hint"
  | "quiz"
  | "plan"
  | "classify"
  | "cleanup"
  | "solve"
  | "chat"
  | "research"
  | "pack.outline"
  | "pack.section"
  | "probe";

/** Capabilities the on-device model does not have; any of them forces the cloud. */
export type CloudNeed =
  | "tools.search"
  | "tools.code"
  | "tools.functions"
  | "chat"
  | "pdf"
  | "audio"
  | "video"
  | "long-output";

export interface TaskSpec {
  kind: TaskKind;
  /** Estimated input tokens (text plus images). */
  inputTokensEst: number;
  needs?: CloudNeed[];
  /** `device-only` keeps the input on the device whatever happens. */
  privacy?: "device-only" | "any";
  urgency?: "interactive" | "background";
  /** Can the input be split and processed piece by piece on the device? */
  chunkable?: boolean;
  /** Default true: cloud work requested offline waits in the queue. */
  queueIfOffline?: boolean;
}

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
}

export type RouteReason =
  | "needs-cloud-capability"
  | "policy-device-only"
  | "chunked-for-device"
  | "too-large-for-device"
  | "offline"
  | "cloud-limit-reached"
  | "device-too-slow"
  | "local-model-ready"
  | "local-model-not-ready"
  | "no-local-model";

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

export type Part =
  | { type: "text"; text: string }
  | { type: "image"; mimeType: "image/png" | "image/jpeg"; base64: string };

export interface GenerateRequest {
  mode: InferenceMode;
  modelClass: ModelClass;
  system?: string;
  parts: Part[];
  /** JSON schema for structured output, in the SDK's own schema format. */
  schema?: unknown;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export interface GenerateResult {
  text: string;
  /** Where the SDK actually ran the request. */
  source: RunTarget;
  inTokens?: number;
  outTokens?: number;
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
}
