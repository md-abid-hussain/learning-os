import type { Flag } from "@learning-os/pack-builder";
import type { Pack, Question } from "@learning-os/schema";
import { leaksAnswer } from "@/study/hintLeak";

/** Where a check points: the item the teacher must look at. */
export interface ItemRef {
  type: "concept" | "question" | "diagram";
  id: string;
}

/** Something that blocks publishing until the teacher resolves it. Worked out from the draft, never stored. */
export interface Check {
  /** Stable, so a resolution (kept on this device) can name it. */
  id: string;
  title: string;
  detail: string;
  to: ItemRef;
  conceptId: string;
  /** The teacher can settle it by leaving it out or confirming it, without changing the draft. */
  resolvable: boolean;
}

export const answerKeyCheckId = (questionId: string) => `answer-key:${questionId}`;
export const diagramCheckId = (conceptId: string) => `diagram:${conceptId}`;

/**
 * The question a build flag about an answer key is about. The Pack Builder names it `${conceptId}:${index}`, the position
 * within the concept's own section, so it is the nth question that belongs to that concept first. Null when it can't be placed.
 */
export function questionForKey(pack: Pack, key: string): Question | null {
  const at = key.lastIndexOf(":");
  if (at < 1) return null;
  const conceptId = key.slice(0, at);
  const index = Number(key.slice(at + 1));
  if (!Number.isInteger(index) || index < 0) return null;
  return pack.questions.filter((q) => q.conceptIds[0] === conceptId)[index] ?? null;
}

const nameOf = (pack: Pack, id: string) => pack.concepts.find((c) => c.id === id)?.title ?? id;

/**
 * Every check that blocks publishing. Build flags (a numeric key that did not match, a diagram that failed) stay until the
 * teacher resolves them; the checks about the draft itself (a hint that gives the answer away, a diagram with no
 * description) are looked at live, so they clear the moment the text is fixed.
 */
export function computeChecks(pack: Pack, flags: readonly Flag[], resolved: ReadonlySet<string>): Check[] {
  const checks: Check[] = [];
  const seen = new Set<string>();
  const add = (check: Check) => {
    if (seen.has(check.id) || resolved.has(check.id)) return;
    seen.add(check.id);
    checks.push(check);
  };

  for (const flag of flags) {
    if (flag.code === "answer-key-mismatch" && flag.targetId) {
      const question = questionForKey(pack, flag.targetId);
      if (!question) continue;
      const computed = typeof flag.detail?.computed === "string" ? flag.detail.computed : undefined;
      add({
        id: answerKeyCheckId(question.id),
        title: `${nameOf(pack, question.conceptIds[0]!)}: an answer key didn't match the maths`,
        detail: computed ? `Running the calculation gives ${computed}, but the key says ${question.answer}.` : "Running the calculation gave a different answer from the key.",
        to: { type: "question", id: question.id },
        conceptId: question.conceptIds[0]!,
        resolvable: true,
      });
    }
    if ((flag.code === "diagram-failed" || flag.code === "diagram-rejected") && flag.targetId && !pack.diagrams.some((d) => d.conceptId === flag.targetId)) {
      add({
        id: diagramCheckId(flag.targetId),
        title: `${nameOf(pack, flag.targetId)}: no diagram`,
        detail: "The drawing failed. Leave it out, or add your own as code.",
        to: { type: "concept", id: flag.targetId },
        conceptId: flag.targetId,
        resolvable: true,
      });
    }
  }

  for (const question of pack.questions) {
    question.hintLadder.forEach((hint, index) => {
      if (leaksAnswer(hint, question))
        add({
          id: `hint:${question.id}:${index}`,
          title: `${nameOf(pack, question.conceptIds[0]!)}: hint ${index + 1} gives the answer away`,
          detail: "Hints should leave the last step to the learner. Edit the hint.",
          to: { type: "question", id: question.id },
          conceptId: question.conceptIds[0]!,
          resolvable: false,
        });
    });
  }
  for (const diagram of pack.diagrams) {
    if (!diagram.alt.trim())
      add({
        id: `alt:${diagram.id}`,
        title: `${nameOf(pack, diagram.conceptId)}: a diagram has no description`,
        detail: "Learners who can't see the diagram rely on its description.",
        to: { type: "diagram", id: diagram.id },
        conceptId: diagram.conceptId,
        resolvable: false,
      });
  }
  return checks;
}

export type ItemStatus = "ok" | "edited" | "review";

/** The outline row's status for a concept: needs review while a check about it is open, else edited or fine. */
export function conceptStatus(conceptId: string, checks: readonly Check[], edited: ReadonlySet<string>): ItemStatus {
  if (checks.some((c) => c.conceptId === conceptId)) return "review";
  return edited.has(conceptId) ? "edited" : "ok";
}
