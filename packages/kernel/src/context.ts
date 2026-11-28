import { route } from "./router";
import type { CloudNeed, Decision, Env, RouteReason, RunTarget, TaskSpec } from "./types";

/**
 * The context planner (architecture.md section 2.2): the one place that decides how a tutor turn reads the learner's
 * material. Pure and synchronous.
 *
 * - `retrieve`: pick a few passages (BM25, then a rerank) and send only those. The shape of the device, and of the cloud
 *   when the scope is too big for one prompt.
 * - `whole`: send the whole scope (the course or the pinned sources) and skip retrieval. Gemini's long context takes it,
 *   so this shape is only ever planned for the cloud.
 *
 * The device budget, from architecture.md section 7: system and mode 600, summary up to 500, the last turns up to 800,
 * six passages of about 250 tokens, the question and the visual-block instructions, leaving room for the answer. When the
 * packed prompt is over the budget the planner drops passages (down to 2), then the summary, then lets the router move the
 * turn to the cloud (`too-large-for-device`).
 */

export const TUTOR_DEVICE_BUDGET = {
  system: 600,
  summaryMax: 500,
  recentMax: 800,
  passage: 250,
  passagesMax: 6,
  passagesMin: 2,
  blockInstructions: 300,
} as const;

/** A scope above this goes to the cloud as retrieved passages, not as a whole prompt (Gemini takes about a million tokens). */
export const CLOUD_WHOLE_SCOPE_MAX_TOKENS = 600_000;
/** An image above this many tokens does not go to the device model. */
export const DEVICE_IMAGE_MAX_TOKENS = 1500;
/** A thread above this many tokens with no summary yet is too long for the device. */
export const DEVICE_THREAD_MAX_TOKENS = 1500;
/** Passages sent with a cloud turn that retrieves. */
export const CLOUD_RETRIEVE_PASSAGES = 12;

export interface ScopeStats {
  /** Tokens of every passage in scope (the course, or the pinned sources). 0 when the scope has no material. */
  scopeTokens: number;
  /** How many passages are in scope. */
  passageCount: number;
  /** Tokens of the learner's new message. */
  questionTokens: number;
  /** Tokens of the rolling summary, when the thread has one. */
  summaryTokens?: number;
  /** Tokens of the last two turns. */
  recentTokens?: number;
  /** Tokens of the whole thread. */
  threadTokens?: number;
  /** Tokens of attached images. */
  imageTokens?: number;
  /** Tokens of the course card, which every tutor prompt carries (MD-511). */
  cardTokens?: number;
  /** The Web switch is on. */
  web?: boolean;
  /** The mode needs to see the whole course (for example a quiz picking weak concepts across every unit). */
  needsWholeCourse?: boolean;
}

export type PlanReason =
  | RouteReason
  | "web-on"
  | "mode-needs-whole-context"
  | "thread-too-long"
  | "image-too-large";

export interface ContextPlan {
  shape: "retrieve" | "whole";
  /** Where the turn runs; null when the Kernel would queue or reject it (see `decision`). */
  target: RunTarget | null;
  /** Why, in the Kernel's words; it feeds the route chip. */
  why: PlanReason;
  /** The router's decision for the planned turn. */
  decision: Decision;
  /** How many passages to retrieve; 0 for `whole`. */
  passages: number;
  /** Whether the rolling summary goes in the prompt (device turns). */
  includeSummary: boolean;
  /** The estimated input tokens the plan was routed with. */
  inputTokensEst: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function packedTokens(stats: ScopeStats, passages: number, withSummary: boolean): number {
  const b = TUTOR_DEVICE_BUDGET;
  return (
    b.system +
    (withSummary ? clamp(stats.summaryTokens ?? 0, 0, b.summaryMax) : 0) +
    clamp(stats.recentTokens ?? 0, 0, b.recentMax) +
    passages * b.passage +
    stats.questionTokens +
    (stats.cardTokens ?? 0) +
    b.blockInstructions +
    (stats.imageTokens ?? 0)
  );
}

export function planContext(task: Pick<TaskSpec, "kind" | "privacy" | "queueIfOffline" | "scope" | "mode" | "needs">, env: Env, stats: ScopeStats): ContextPlan {
  const needs: CloudNeed[] = [...(task.needs ?? [])];
  let forced: PlanReason | null = null;
  if (stats.web) {
    needs.push("grounding");
    forced = "web-on";
  } else if (stats.needsWholeCourse || task.scope?.kind === "whole") {
    needs.push("whole-context");
    forced = "mode-needs-whole-context";
  } else if ((stats.imageTokens ?? 0) > DEVICE_IMAGE_MAX_TOKENS) {
    needs.push("long-output");
    forced = "image-too-large";
  } else if ((stats.threadTokens ?? 0) > DEVICE_THREAD_MAX_TOKENS && stats.summaryTokens === undefined) {
    needs.push("chat");
    forced = "thread-too-long";
  }

  // Device packing: the most passages that fit, then no summary; the router moves the turn to the cloud if that is still too big.
  const want = clamp(stats.passageCount, 0, TUTOR_DEVICE_BUDGET.passagesMax);
  const budget = 6000;
  let passages = want;
  let withSummary = true;
  while (passages > Math.min(TUTOR_DEVICE_BUDGET.passagesMin, want) && packedTokens(stats, passages, withSummary) > budget) passages--;
  if (packedTokens(stats, passages, withSummary) > budget) withSummary = false;
  const inputTokensEst = packedTokens(stats, passages, withSummary);

  const spec: TaskSpec = {
    kind: task.kind,
    inputTokensEst,
    needs,
    privacy: task.privacy,
    queueIfOffline: task.queueIfOffline,
    mode: task.mode,
    scope: task.scope,
  };
  const decision = route(spec, env);
  if (decision.action !== "run") {
    return { shape: "retrieve", target: null, why: decision.reason, decision, passages, includeSummary: withSummary, inputTokensEst };
  }
  if (decision.target === "device") {
    return { shape: "retrieve", target: "device", why: decision.reason, decision, passages, includeSummary: withSummary, inputTokensEst };
  }
  const why: PlanReason = forced ?? decision.reason;
  if (stats.scopeTokens > 0 && stats.scopeTokens <= CLOUD_WHOLE_SCOPE_MAX_TOKENS) {
    return { shape: "whole", target: "cloud", why, decision, passages: 0, includeSummary: false, inputTokensEst: stats.scopeTokens + stats.questionTokens };
  }
  const cloudPassages = clamp(stats.passageCount, 0, CLOUD_RETRIEVE_PASSAGES);
  return { shape: "retrieve", target: "cloud", why, decision, passages: cloudPassages, includeSummary: false, inputTokensEst };
}
