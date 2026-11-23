import type { CloudNeed, InferenceMode, RouteReason, SamplingMode, Trace } from "@learning-os/kernel";
import { modelRoute } from "@/ai/firebaseAdapter";
import { currentModels } from "@/ai/remoteSettings";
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
  "set-to-cloud": "this kind of task is set to start in the cloud",
  "local-model-ready": "this device's model is ready",
  "local-model-not-ready": "this device's model isn't ready yet",
  "no-local-model": "no on-device model here",
  "escalated-invalid-output": "checked by the cloud because the device's answer was unusable",
  "escalated-low-confidence": "checked by the cloud because the device was unsure",
  "escalated-no-first-word": "the cloud answered because the device was taking too long to start",
};

/** Full sentences for the "Why" row of the trace drawer. */
export const REASON_LONG: Record<RouteReason, string> = {
  "needs-cloud-capability": "This needed something only the cloud can do.",
  "policy-device-only": "Your workspace keeps this on the device.",
  "chunked-for-device": "This was split into pieces so this device could handle it.",
  "too-large-for-device": "This was longer than this device can take, so it moved to the cloud.",
  offline: "You were offline.",
  "cloud-limit-reached": "Your workspace has used today's cloud allowance.",
  "device-too-slow": "This device is slow for this kind of task, so the cloud answered.",
  "set-to-cloud": "This kind of task is set to start in the cloud, so the cloud answered.",
  "local-model-ready": "This was short enough for this device, and its model was ready.",
  "local-model-not-ready": "This device's model wasn't ready yet, so the cloud answered.",
  "no-local-model": "This device can't run the on-device model, so the cloud answered.",
  "escalated-invalid-output": "The device's answer still wasn't usable after a second try, so the cloud answered.",
  "escalated-low-confidence": "Checked by the cloud because the device was unsure.",
  "escalated-no-first-word": "The device was taking too long to start, so the cloud answered.",
};

/** What a task needed from the cloud, in plain words, most telling first. */
const NEED_WORDS: [CloudNeed, string][] = [
  ["pdf", "needed a PDF"],
  ["tools.search", "needed a web search"],
  ["tools.code", "needed to run code"],
  ["tools.functions", "needed a tool"],
  ["audio", "needed audio"],
  ["video", "needed video"],
  ["chat", "needed a conversation"],
  ["long-output", "needed a long answer"],
  ["non-english", "was not in English"],
  ["learner-chose-cloud", "was one you sent to the cloud"],
  ["cloud-first", "is work only the cloud does"],
  ["deep", "needed the deepest model"],
];

/** The handoff reason in a few plain words: "too long for this device", "needed a PDF", "checked by the cloud because the device was unsure". */
export function handoffShort(trace: Pick<Trace, "reason" | "needs">): string {
  if (trace.reason === "needs-cloud-capability") {
    const found = NEED_WORDS.find(([need]) => trace.needs?.includes(need));
    if (found) return found[1];
  }
  return REASON_SHORT[trace.reason];
}

/** The same as a sentence for the trace drawer. */
export function handoffLong(trace: Pick<Trace, "reason" | "needs">): string {
  const words = trace.reason === "needs-cloud-capability" ? handoffShort(trace) : null;
  return words && words !== REASON_SHORT[trace.reason] ? `The cloud answered because this task ${words}.` : REASON_LONG[trace.reason];
}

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
  return modelRoute(trace.modelClass, currentModels(), hasCreditsProject).model;
}

export function seconds(ms: number | null): string {
  return ms === null ? "n/a" : `${(ms / 1000).toFixed(1)} s`;
}

/** One line per thing the Kernel checked in plain code around a model run, in words a learner reads. */
export function codeCheckLines(checks: Trace["codeChecks"]): string[] {
  return (checks ?? []).map((check) => {
    // "Found by search, ranked on this device" is said only when a model re-ranked the search results.
    if (check.kind === "passage") return `Found the passage "${check.text}" in your pack${check.detail?.includes("ranked") ? ` (${check.detail})` : ""}`;
    const what = check.kind === "maths" ? "Sum" : "Conversion";
    const who = check.stage === "before" ? "in your answer" : "in the answer written";
    return check.result === "ok" ? `${what} ${who}: ${check.text} is right` : `${what} ${who}: ${check.text} is wrong (${check.detail ?? "it does not add up"})`;
  });
}
