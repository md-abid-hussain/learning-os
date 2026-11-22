import type { Pack, Question } from "@learning-os/schema";

export const ONBOARDING_STEPS = ["device", "goal", "quick-check", "start"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export function isOnboardingStep(value: string | undefined): value is OnboardingStep {
  return ONBOARDING_STEPS.includes(value as OnboardingStep);
}

export interface CheckItem {
  packId: string;
  packTitle: string;
  conceptId: string;
  conceptTitle: string;
  questionId: string;
  stem: string;
  language: string;
  kind: "mcq" | "written";
  options: string[];
  answer: string;
  question: Question;
}

function itemFor(pack: Pack, question: Question, conceptTitle: string, kind: CheckItem["kind"]): CheckItem {
  return {
    packId: pack.id,
    packTitle: pack.title,
    conceptId: question.conceptIds[0] ?? "",
    conceptTitle,
    questionId: question.id,
    stem: question.stem,
    language: pack.language,
    kind,
    options: question.options ?? [],
    answer: typeof question.answer === "string" ? question.answer : "",
    question,
  };
}

/**
 * Up to eight questions for the setup check. Multiple choice is always included.
 * Written questions are included only when `written` is set; a device-only workspace with no local model leaves them out.
 */
export function quickCheck(packs: readonly Pack[], limit = 8, written = false): CheckItem[] {
  const items: CheckItem[] = [];
  for (const pack of packs) {
    for (const question of pack.questions) {
      const conceptId = question.conceptIds[0];
      const concept = pack.concepts.find((item) => item.id === conceptId);
      if (!conceptId || !concept) continue;
      const mcq = question.type === "mcq" && (question.options?.length ?? 0) >= 2 && typeof question.answer === "string";
      const essay = written && (question.type === "short" || question.type === "long") && question.rubric;
      if (!mcq && !essay) continue;
      items.push(itemFor(pack, question, concept.title, mcq ? "mcq" : "written"));
      if (items.length >= limit) return items;
    }
  }
  return items;
}
