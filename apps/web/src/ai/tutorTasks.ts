import type { Kernel, Task, Turn } from "@learning-os/kernel";
import {
  ASK,
  ASK_LIMITS,
  COMMON,
  buildAsk,
  buildExplain,
  buildResearch,
  dataPart,
  newestThatFit,
  threadFitsDevice,
  type AskInput,
  type ExplainInput,
  type ResearchInput,
} from "./tutorPrompts";

/** On-device answers are in English only at launch; text in any other language goes to the cloud. */
export const isEnglish = (language: string): boolean => /^en(?:[-_]|$)/i.test(language.trim());

/**
 * "Explain it another way" on a passage of a concept. A single-turn task that the Kernel routes: on the device when its model
 * is ready (including offline), otherwise the cloud. Pack text goes in as delimited data parts, never as instructions.
 */
export function explainTask(input: ExplainInput): Task {
  const request = buildExplain(input);
  return {
    kind: "explain",
    system: request.system,
    parts: request.parts,
    maxOutputTokens: request.maxOutputTokens,
    ...(isEnglish(input.language) ? {} : { needs: ["non-english" as const] }),
  };
}

// ------------------------------------------------------------------ questions about a passage (MD-300)

export type AskTaskInput = AskInput & { language: string };

export interface AskPlan {
  task: Task;
  /**
   * `single-turn`: the passage, the question and the thread (when it is short) go in one message, which the device answers
   * when it can. `thread`: the thread has outgrown one on-device message, so it goes as a conversation (`chat`), which is
   * cloud-only by the handoff policy.
   */
  route: "single-turn" | "thread";
}

const languageNeeds = (language: string) => (isEnglish(language) ? {} : { needs: ["non-english" as const] });

/** A question about a passage as one single-turn `explain` task: device-first, online or offline. */
export function askSingleTask(input: AskTaskInput, options: { cloud?: boolean } = {}): Task {
  const request = buildAsk(input);
  const needs = [...(isEnglish(input.language) ? [] : (["non-english"] as const)), ...(options.cloud ? (["learner-chose-cloud"] as const) : [])];
  return { kind: "explain", system: request.system, parts: request.parts, maxOutputTokens: request.maxOutputTokens, ...(needs.length ? { needs } : {}) };
}

/** The same question as the next turn of a conversation about the passage. A `chat` task: the cloud, with the thread as history. */
export function askThreadTask(input: AskTaskInput): Task {
  const first = buildAsk({ ...input, thread: [] });
  const [instruction, passage, context] = first.parts;
  const history: Turn[] = [];
  input.thread.forEach((turn, index) => {
    history.push({
      role: "user",
      parts: index === 0 ? [instruction!, passage!, context!, dataPart("QUESTION", turn.question)] : [dataPart("QUESTION", turn.question)],
    });
    history.push({ role: "model", parts: [{ type: "text", text: turn.answer }] });
  });
  return {
    kind: "chat",
    system: `${COMMON.system}

${ASK.system}`,
    // With no earlier turns the new question is the first message, so it carries the passage itself.
    parts: input.thread.length ? [dataPart("QUESTION", input.question.slice(0, ASK_LIMITS.question))] : first.parts,
    history,
    maxOutputTokens: first.maxOutputTokens,
    ...languageNeeds(input.language),
  };
}

/**
 * Where a question about a passage goes. A short thread rides inside one on-device message. A thread that has outgrown the
 * device goes to the cloud as a conversation; when the cloud cannot be used right now (offline, a device-only workspace,
 * the allowance used up) the device answers anyway, from the newest turns that fit, so a question is never lost.
 * `cloud` is the learner's "Ask the cloud for more".
 */
export function planAsk(kernel: Pick<Kernel, "plan">, input: AskTaskInput, options: { cloud?: boolean } = {}): AskPlan {
  const fits = threadFitsDevice(input.thread);
  if (input.thread.length > 0 && (options.cloud || !fits)) {
    const task = askThreadTask(input);
    if (kernel.plan(task).action === "run") return { task, route: "thread" };
  }
  const thread = fits ? input.thread : newestThatFit(input.thread);
  return { task: askSingleTask({ ...input, thread }, { cloud: options.cloud && input.thread.length === 0 }), route: "single-turn" };
}

// ------------------------------------------------------------------ research (MD-301)

/** Research with Google Search grounding: a cloud-only task by the handoff policy, so offline it waits and a device-only workspace refuses it. */
export function researchTask(input: ResearchInput): Task {
  const request = buildResearch(input);
  return { kind: "research", system: request.system, parts: request.parts, maxOutputTokens: request.maxOutputTokens, searchGrounding: true };
}
