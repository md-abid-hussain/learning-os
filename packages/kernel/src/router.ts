import { ON_DEVICE_INPUT_BUDGET } from "./limits";
import { effectiveProfile, isForcedToCloud, startFor } from "./overrides";
import { escalationDecision } from "./policy";
import type { CloudNeed, Decision, Env, InferenceMode, ModelClass, RouteReason, TaskSpec } from "./types";

const run = (
  target: "device" | "cloud",
  mode: InferenceMode,
  modelClass: ModelClass,
  reason: RouteReason,
  chunked = false,
): Decision => ({ action: "run", target, mode, modelClass, reason, chunked });

/**
 * The deep model wins over the tools model, which wins over the smart model. The fast tier stands in for the smart and
 * the deep model when the caller asked for it, and for a plain Google Search or URL context read (the study agent's
 * `web_search` and `read_url`), never for function calling, code execution or the speech model.
 */
function cloudClassFor(needs: CloudNeed[], tier?: "fast"): ModelClass {
  if (needs.includes("speech")) return "tts";
  const tools = needs.some((n) => n.startsWith("tools.") || n === "grounding" || n === "url-context");
  const callsOrCode = needs.includes("tools.functions") || needs.includes("tools.code");
  if (tier === "fast" && !callsOrCode) return "cloudFast";
  if (needs.includes("deep")) return "cloudDeep";
  return tools ? "cloudTools" : "cloudSmart";
}

/**
 * Decide where a task runs. Pure and synchronous: every rule is covered by a table test.
 * Rules are checked in order and the first match wins.
 */
export function route(task: TaskSpec, rawEnv: Env): Decision {
  // The on-device model is called from a window only: in a worker or an extension service worker the device is not there.
  const env: Env = rawEnv.context && rawEnv.context !== "window" && rawEnv.device !== "unavailable" ? { ...rawEnv, device: "unavailable" } : rawEnv;
  const profile = effectiveProfile(task.kind, env);
  // The Route sheet: "cloud" acts like a switch to the cloud for this task; "device" lifts the slow-device rule below.
  const forcedToCloud = isForcedToCloud(task.kind, env) || (env.routePref === "cloud" && profile.start === "device" && !profile.staysOnDevice);
  // A switch to the device lifts the table's "cloud only"; the task's own needs (chat, tools, PDF) still force the cloud.
  const tableCloud = profile.start === "cloud";
  // A task re-run for an escalation goes where the policy says, or (when the policy forbids it) routes as usual.
  if (task.escalation) {
    const moved = escalationDecision(task, env, task.escalation);
    if (moved.escalate) return moved.decision;
  }
  // A kind that is cloud-only by policy needs the cloud like a PDF does; a screen never says so.
  const needs: CloudNeed[] = tableCloud ? [...(task.needs ?? []), "cloud-first"] : (task.needs ?? []);
  const needsCloud = needs.length > 0;
  const deviceOnly = task.privacy === "device-only" || env.policyDeviceOnly;
  const deviceReady = env.device === "ready";
  const cloudAllowed = !env.cloudBudgetExhausted;
  const canQueue = task.queueIfOffline !== false;
  const budget = !tableCloud ? Math.min(ON_DEVICE_INPUT_BUDGET[env.platform], profile.deviceInputTokens) : ON_DEVICE_INPUT_BUDGET[env.platform];
  const tooLarge = task.inputTokensEst > budget;
  const chunkable = task.chunkable ?? profile.chunkable;
  const urgency = task.urgency ?? profile.urgency;

  // 0. Contradiction: the task cannot run on the device, and may not leave it.
  if (needsCloud && deviceOnly) {
    return { action: "reject", code: "NEEDS_CLOUD_BUT_DEVICE_ONLY", reason: "policy-device-only" };
  }

  // 1. Capabilities the on-device model lacks (tools, chat, PDF, audio, video, long output).
  if (needsCloud) {
    if (!cloudAllowed) return { action: "reject", code: "CLOUD_LIMIT_REACHED", reason: "cloud-limit-reached" };
    if (!env.online) {
      return canQueue ? { action: "queue", reason: "offline" } : { action: "reject", code: "OFFLINE", reason: "offline" };
    }
    return run("cloud", "ONLY_IN_CLOUD", cloudClassFor(needs, task.cloudTier), "needs-cloud-capability");
  }

  // 1b. A runtime switch sent this kind to the cloud. It is a preference, not a need: when the cloud cannot be used
  // (offline, allowance used up, input that must stay here) the task routes as usual, which means the device.
  if (forcedToCloud && !deviceOnly && env.online && cloudAllowed) {
    return run("cloud", "ONLY_IN_CLOUD", cloudClassFor(needs) === "cloudSmart" ? "cloudFast" : cloudClassFor(needs), "set-to-cloud");
  }

  // 2. Input must stay on the device (task setting or workspace policy).
  if (deviceOnly) {
    if (!deviceReady) return { action: "reject", code: "NEEDS_LOCAL_MODEL", reason: "policy-device-only" };
    if (tooLarge && !chunkable) {
      return { action: "reject", code: "TOO_LARGE_FOR_DEVICE", reason: "policy-device-only" };
    }
    return run("device", "ONLY_ON_DEVICE", "device", "policy-device-only", tooLarge);
  }

  // 3. Input larger than the on-device budget.
  if (tooLarge) {
    if (deviceReady && chunkable) {
      const mode = env.online && cloudAllowed ? "PREFER_ON_DEVICE" : "ONLY_ON_DEVICE";
      return run("device", mode, "device", "chunked-for-device", true);
    }
    if (!cloudAllowed) return { action: "reject", code: "CLOUD_LIMIT_REACHED", reason: "cloud-limit-reached" };
    if (!env.online) {
      return canQueue ? { action: "queue", reason: "offline" } : { action: "reject", code: "OFFLINE", reason: "offline" };
    }
    return run("cloud", "ONLY_IN_CLOUD", cloudClassFor(needs), "too-large-for-device");
  }

  // 4. Offline: the device is the only option.
  if (!env.online) {
    if (deviceReady) return run("device", "ONLY_ON_DEVICE", "device", "offline");
    return canQueue ? { action: "queue", reason: "offline" } : { action: "reject", code: "OFFLINE", reason: "offline" };
  }

  // 5. Cloud allowance used up: on-device tutoring keeps working.
  if (!cloudAllowed) {
    if (deviceReady) return run("device", "ONLY_ON_DEVICE", "device", "cloud-limit-reached");
    return { action: "reject", code: "CLOUD_LIMIT_REACHED", reason: "cloud-limit-reached" };
  }

  // 6. Local model ready.
  if (deviceReady) {
    // A device measured as slow sends interactive work to the cloud. It is ONLY_IN_CLOUD, not PREFER_IN_CLOUD: the SDK's own
    // fallback to the device is silent and can take most of a minute, while a failed cloud call here is the Kernel's, which
    // runs the task once on the device at once and says so (reason "cloud-failed", `onWait` "fallback").
    // A switch to "Device" for this kind (even one equal to the table's start) is a choice to keep it here, like the Route sheet's.
    if (env.deviceSpeed === "slow" && urgency === "interactive" && env.routePref !== "device" && !env.pinnedToDevice?.includes(task.kind)) {
      return run("cloud", "ONLY_IN_CLOUD", "cloudFast", "device-too-slow");
    }
    // The SDK falls back to the cloud by itself if the local run fails.
    return run("device", "PREFER_ON_DEVICE", "device", "local-model-ready");
  }

  // 7. No usable local model right now.
  if (env.device === "downloading") return run("cloud", "PREFER_IN_CLOUD", "cloudFast", "local-model-not-ready");
  return run("cloud", "ONLY_IN_CLOUD", "cloudFast", "no-local-model");
}
