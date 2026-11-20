import type { InferenceMode, RouteReason, SamplingMode, Trace } from "@learning-os/kernel";
import { DEFAULT_MODELS, modelRoute } from "@/ai/firebaseAdapter";
import { hasCreditsProject } from "@/firebase";

/** Where a result ran, in the words the design system uses. */
export type RunTargetKind = "device" | "cloud" | "queued" | "none";

export const RUN_LABEL: Record<Exclude<RunTargetKind, "none">, string> = {
  device: "On this device",
  cloud: "Cloud",
  queued: "Will run when online",
};

export const SWITCHED_LABEL = "Switched to cloud";
export const SWITCHED_TOOLTIP = "This one was too long for your device, so the cloud handled it.";

/** Short reason phrases for the badge's accessible name and tooltip. */
export const REASON_SHORT: Record<RouteReason, string> = {
  "needs-cloud-capability": "needs a cloud feature",
  "policy-device-only": "your workspace keeps this on the device",
  "chunked-for-device": "split into pieces for this device",
  "too-large-for-device": "too long for this device",
  offline: "offline",
  "cloud-limit-reached": "cloud allowance reached",
  "device-too-slow": "this device is slow for this task",
  "local-model-ready": "this device's model is ready",
  "local-model-not-ready": "this device's model isn't ready yet",
  "no-local-model": "no on-device model here",
};

/** Full sentences for the "Why" row of the trace drawer. */
export const REASON_LONG: Record<RouteReason, string> = {
  "needs-cloud-capability": "This needed something only the cloud can do.",
  "policy-device-only": "Your workspace keeps this on the device.",
  "chunked-for-device": "This was split into pieces so this device could handle it.",
  "too-large-for-device": "This was longer than this device can take, so it moved to the cloud.",
  offline: "You were offline.",
  "cloud-limit-reached": "Your workspace has used this month's cloud allowance.",
  "device-too-slow": "This device is slow for this kind of task, so the cloud answered.",
  "local-model-ready": "This was short enough for this device, and its model was ready.",
  "local-model-not-ready": "This device's model wasn't ready yet, so the cloud answered.",
  "no-local-model": "This device can't run the on-device model, so the cloud answered.",
};

export const MODE_LABEL: Record<InferenceMode, string> = {
  PREFER_ON_DEVICE: "Prefer on device",
  ONLY_ON_DEVICE: "Only on device",
  PREFER_IN_CLOUD: "Prefer cloud",
  ONLY_IN_CLOUD: "Only in the cloud",
};

export const SAMPLING_LABEL: Record<SamplingMode, string> = {
  "most-predictable": "Most predictable (greedy)",
  balanced: "Balanced (Chrome's default)",
};

export function modelName(trace: Trace): string {
  if (trace.target === "device") return "On-device model";
  return modelRoute(trace.modelClass, DEFAULT_MODELS, hasCreditsProject).model;
}

export function seconds(ms: number | null): string {
  return ms === null ? "n/a" : `${(ms / 1000).toFixed(1)} s`;
}
