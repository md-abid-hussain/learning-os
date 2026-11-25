import type { Pack, Question } from "@learning-os/schema";

export interface Why {
  problem: string;
  steps: string[];
}

/**
 * What to show after a wrong answer. Questions carry no explanation of their own, so it is the pack's worked example for the
 * question's concept (the first one that names it). A pack with none gives null, and the screen shows the correct answer.
 */
export function whyFor(pack: Pick<Pack, "workedExamples">, question: Pick<Question, "conceptIds">): Why | null {
  // The example for the question's own (first) concept, else one that shares any concept with it.
  const example = pack.workedExamples.find((w) => w.conceptIds.includes(question.conceptIds[0]!)) ?? pack.workedExamples.find((w) => w.conceptIds.some((id) => question.conceptIds.includes(id)));
  return example ? { problem: example.problem, steps: example.steps } : null;
}
