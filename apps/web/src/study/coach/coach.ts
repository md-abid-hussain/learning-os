import { runAgent, type AgentResult, type AgentStep, type Kernel, type Task } from "@learning-os/kernel";
import type { PackState } from "@learning-os/learner-model";
import type { Pack } from "@learning-os/schema";
import { buildCoach } from "@/ai/tutorPrompts";
import { learnerProgressTool, packLookupTool, saveToLibraryTool, type SaveDeps } from "./tools";

/** What the learner asks by default. */
export const REVISE_QUESTION = "What should I revise?";

export interface CoachDeps extends SaveDeps {
  kernel: Kernel;
  pack: Pack;
  /** The learner's state now, read each time the model asks for progress (it changes while the coach works). */
  state(): PackState;
  now?: () => number;
  question: string;
  signal?: AbortSignal;
  onStep?: (step: AgentStep) => void;
}

/** A coach turn is limited: a few model turns, a few tool calls per turn, and a short answer. */
export const COACH_LIMITS = { maxSteps: 6, maxToolCallsPerStep: 4, maxTokens: 60_000 } as const;

/**
 * Run the study coach: the agent runner (ADR-010) with the coach's three tools. Every model turn goes through the Kernel and
 * Firebase AI Logic, cloud only. Returns the result and the steps, which the panel shows as the trace.
 */
export function runCoach(deps: CoachDeps): Promise<AgentResult> {
  const request = buildCoach(deps.question);
  const now = deps.now ?? (() => Date.now());
  return runAgent({
    kernel: deps.kernel,
    system: request.system,
    input: request.parts,
    tools: [
      packLookupTool(deps.pack, { kernel: deps.kernel }),
      learnerProgressTool(deps.pack, { state: deps.state, now }),
      saveToLibraryTool(deps.pack, { confirm: deps.confirm, save: deps.save }),
    ],
    limits: { ...COACH_LIMITS, maxOutputTokensPerStep: request.maxOutputTokens },
    signal: deps.signal,
    onStep: deps.onStep,
    kind: "agent",
    now,
  });
}

/** A representative coach turn, for asking the Kernel whether the coach can run right now without starting it. */
export const coachProbeTask = (): Task => ({ kind: "agent", parts: [], needs: ["tools.functions"], queueIfOffline: false, urgency: "background" });

/** One line of the visible trace: what the coach did, and where it ran. */
export interface TraceLine {
  key: string;
  /** "Asked the cloud model", "Ran pack_lookup" ... */
  title: string;
  detail: string;
  /** Where it ran: the model in the cloud, or a tool in this app's code. */
  where: "cloud" | "code";
  tone: "ok" | "problem";
}

const OUTCOME_PROBLEM = { refused: "was refused", "invalid-args": "was given bad arguments", error: "failed" } as const;

function argsText(args: Record<string, unknown>): string {
  const text = Object.entries(args)
    .map(([key, value]) => `${key}: ${typeof value === "string" ? `"${value.length > 60 ? `${value.slice(0, 60)}…` : value}"` : JSON.stringify(value)}`)
    .join(", ");
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
}

function resultText(name: string, response: Record<string, unknown>): string {
  if (name === "pack_lookup") {
    const found = `${response.found ?? 0} result${response.found === 1 ? "" : "s"}`;
    const how = response.ranked === "device" ? "found by search, ranked on this device" : response.ranked === "cloud" ? "found by search, ranked in the cloud" : "found by search";
    return `${found}, ${how}`;
  }
  if (name === "learner_progress") {
    const concepts = Array.isArray(response.concepts) ? response.concepts.length : 0;
    return `${concepts} concept${concepts === 1 ? "" : "s"}, ${response.cardsDue ?? 0} card${response.cardsDue === 1 ? "" : "s"} due`;
  }
  if (name === "save_to_library") return response.saved === true ? "Saved after you confirmed" : "Not saved";
  return "Done";
}

/** The steps of a run as lines a learner can read. Tool results are summarised, never shown raw. */
export function traceLines(steps: readonly AgentStep[]): TraceLine[] {
  return steps.map((step) => {
    if (step.type === "model") {
      const asked = step.calls.length;
      return {
        key: `m${step.index}`,
        title: asked > 0 ? `Cloud model asked for ${asked} tool${asked === 1 ? "" : "s"}` : "Cloud model wrote the answer",
        detail: `${step.result.usage.inTokens.toLocaleString()} in · ${step.result.usage.outTokens.toLocaleString()} out${step.result.usage.estimated ? " (estimated)" : ""}`,
        where: "cloud",
        tone: "ok",
      };
    }
    const problem = step.outcome === "ok" ? null : OUTCOME_PROBLEM[step.outcome];
    return {
      key: `t${step.index}`,
      title: `Ran ${step.call.name} in code`,
      detail: problem ? `${argsText(step.call.args)} ${problem}` : `${argsText(step.call.args) || "no arguments"} → ${resultText(step.call.name, step.response)}`,
      where: "code",
      tone: problem ? "problem" : "ok",
    };
  });
}
