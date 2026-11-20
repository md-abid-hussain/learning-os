import type { Task } from "@learning-os/kernel";
import { buildExplain, type ExplainInput } from "./tutorPrompts";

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
    urgency: "interactive",
    ...(isEnglish(input.language) ? {} : { needs: ["non-english" as const] }),
  };
}
