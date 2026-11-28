import { CLOUD_RETRIEVE_PASSAGES, TUTOR_DEVICE_BUDGET, type Task } from "@learning-os/kernel";
import type { Passage } from "@learning-os/schema";
import { labelPassages, type Sent } from "@/features/library/lib/ask";
import { buildTurnTask, recentHistory, type TurnInput } from "./turn";

/**
 * A whole-course prompt is planned for the cloud. When the cloud cannot take it and the device runs it instead (the SDK falls
 * back inside the call), thirty-odd passages overflow the on-device model. This builds the prompt the device can take: the
 * top few passages for the question and only the last two exchanges, pinned to the device so it cannot move again.
 */
export async function deviceSizedTurn(input: {
  turn: Omit<TurnInput, "sent" | "history">;
  history: readonly { role: "user" | "tutor"; text: string }[];
  titles: ReadonlyMap<string, string>;
  search: (question: string, k: number) => Promise<Passage[]>;
}): Promise<{ task: Task; sent: Sent[] }> {
  const found = await input.search(input.turn.question, TUTOR_DEVICE_BUDGET.passagesMax);
  const sent = labelPassages(found.slice(0, TUTOR_DEVICE_BUDGET.passagesMax), new Map([...input.titles].map(([id, title]) => [id, { id, title }])));
  const task = buildTurnTask({ ...input.turn, sent, history: recentHistory(input.history, 2), sizing: "device" });
  return { task: { ...task, privacy: "device-only" }, sent };
}

/**
 * Whether a turn picks a few passages for the question (retrieval) rather than sending the whole course. Check my work always
 * does: the model has to mark the learner's working against the few passages that matter, and a whole course (32 passages on a
 * small course) made it misquote the working and take the device model past what it can hold. Web turns retrieve too.
 */
export const retrievesPassages = (shape: "whole" | "retrieve", mode: string, web: boolean): boolean => shape === "retrieve" || web || mode === "check";

/**
 * How many passages a retrieving turn takes: the plan's count, or, for a whole-course plan that retrieves anyway (it plans
 * none), the cloud's retrieve count. It used to be one passage then (MD-511).
 */
export const retrieveCount = (plan: { shape: "whole" | "retrieve"; target: "device" | "cloud" | null; passages: number }): number =>
  plan.passages > 0 ? plan.passages : plan.target === "device" ? TUTOR_DEVICE_BUDGET.passagesMax : CLOUD_RETRIEVE_PASSAGES;

/** The turn was planned for the cloud as the whole course, but the device is the one that answered. */
export const ranWholeOnDevice = (shape: "whole" | "retrieve", target: string): boolean => shape === "whole" && target === "device";
