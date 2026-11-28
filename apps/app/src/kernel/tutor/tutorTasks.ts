import type { Kernel, Task, Turn } from "@learning-os/kernel";
import {
  buildAsk,
  buildExplain,
  type AskInput,
  type ExplainInput,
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

/** A question about a passage as one single-turn `explain` task: device-first, online or offline. */
export function askSingleTask(input: AskTaskInput, options: { cloud?: boolean } = {}): Task {
  const request = buildAsk(input);
  const needs = [...(isEnglish(input.language) ? [] : (["non-english"] as const)), ...(options.cloud ? (["learner-chose-cloud"] as const) : [])];
  return { kind: "explain", system: request.system, parts: request.parts, maxOutputTokens: request.maxOutputTokens, ...(needs.length ? { needs } : {}) };
}
