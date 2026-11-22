import type { Pack } from "@learning-os/schema";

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
  options: string[];
  answer: string;
}

/** Up to eight multiple-choice questions, checked in the page with no model call. */
export function quickCheck(packs: readonly Pack[], limit = 8): CheckItem[] {
  const items: CheckItem[] = [];
  for (const pack of packs) {
    for (const question of pack.questions) {
      if (question.type !== "mcq" || !question.options || question.options.length < 2 || typeof question.answer !== "string") continue;
      const conceptId = question.conceptIds[0];
      const concept = pack.concepts.find((item) => item.id === conceptId);
      if (!conceptId || !concept) continue;
      items.push({
        packId: pack.id,
        packTitle: pack.title,
        conceptId,
        conceptTitle: concept.title,
        questionId: question.id,
        stem: question.stem,
        options: question.options,
        answer: question.answer,
      });
      if (items.length >= limit) return items;
    }
  }
  return items;
}
