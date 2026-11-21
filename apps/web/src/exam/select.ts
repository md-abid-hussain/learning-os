import type { Question } from "@learning-os/schema";

/**
 * Choosing a test's questions from a pack's question bank. Pure: no AI, no network. A question belongs to the first
 * concept it lists, so each question is counted once in the table.
 */

/** The columns of the builder's table. "Written" is a short or long answer marked against a rubric. */
export type Kind = "mcq" | "numeric" | "written";
export const KINDS: readonly Kind[] = ["mcq", "numeric", "written"];
export const KIND_LABEL: Record<Kind, string> = { mcq: "Multiple choice", numeric: "Numeric", written: "Written" };

export const kindOf = (q: Pick<Question, "type">): Kind => (q.type === "mcq" ? "mcq" : q.type === "numeric" ? "numeric" : "written");
export const isWritten = (q: Pick<Question, "type">): boolean => kindOf(q) === "written";

export type Counts = Record<Kind, number>;
/** How many questions of each kind to take, by concept id. */
export type Plan = Record<string, Partial<Counts>>;

const empty = (): Counts => ({ mcq: 0, numeric: 0, written: 0 });
const primaryConcept = (q: Question) => q.conceptIds[0]!;

/** How many of each kind the bank holds, by concept. */
export function bank(questions: readonly Question[]): Map<string, Counts> {
  const out = new Map<string, Counts>();
  for (const q of questions) {
    const row = out.get(primaryConcept(q)) ?? empty();
    row[kindOf(q)] += 1;
    out.set(primaryConcept(q), row);
  }
  return out;
}

/** Marks a question is worth: 1 for an exactly marked one, the rubric total for a written one. */
export function marksOf(q: Question): number {
  return isWritten(q) ? (q.rubric?.criteria.reduce((sum, c) => sum + c.marks, 0) ?? 1) : 1;
}

/** Rough minutes a learner needs: a minute for multiple choice, two for a number, four for a written answer. */
export function estimateMinutes(questions: readonly Question[]): number {
  const minutes: Record<Kind, number> = { mcq: 1, numeric: 2, written: 4 };
  return Math.max(1, Math.round(questions.reduce((sum, q) => sum + minutes[kindOf(q)], 0)));
}

/** The counts in a plan, never more than the bank holds and never below 0. */
export function clampPlan(questions: readonly Question[], plan: Plan): Plan {
  const have = bank(questions);
  const out: Plan = {};
  for (const [concept, counts] of Object.entries(plan)) {
    const limit = have.get(concept) ?? empty();
    const row: Partial<Counts> = {};
    for (const kind of KINDS) row[kind] = Math.max(0, Math.min(limit[kind], Math.floor(counts[kind] ?? 0)));
    out[concept] = row;
  }
  return out;
}

/** The questions a plan picks, in the pack's order (the first ones of each kind within a concept). */
export function pickQuestions(questions: readonly Question[], plan: Plan): Question[] {
  const taken = new Map<string, number>();
  const picked: Question[] = [];
  for (const q of questions) {
    const want = plan[primaryConcept(q)]?.[kindOf(q)] ?? 0;
    const key = `${primaryConcept(q)}|${kindOf(q)}`;
    const have = taken.get(key) ?? 0;
    if (have < want) {
      picked.push(q);
      taken.set(key, have + 1);
    }
  }
  return picked;
}

/**
 * Spread `total` questions over the concepts, one at a time in turn, so every concept is covered before any gets a second.
 * Within a concept the kind with the most spare questions goes next, so a short test still mixes. Stops when the bank runs out.
 */
export function autoPlan(questions: readonly Question[], total: number): Plan {
  const have = bank(questions);
  const concepts = [...have.keys()];
  const plan: Plan = Object.fromEntries(concepts.map((c) => [c, empty()]));
  let left = Math.max(0, Math.floor(total));
  let progress = true;
  while (left > 0 && progress) {
    progress = false;
    for (const concept of concepts) {
      if (left === 0) break;
      const row = plan[concept] as Counts;
      const limit = have.get(concept)!;
      const next = KINDS.filter((k) => row[k] < limit[k]).sort((a, b) => limit[b] - row[b] - (limit[a] - row[a]))[0];
      if (!next) continue;
      row[next] += 1;
      left -= 1;
      progress = true;
    }
  }
  return plan;
}

export const planTotal = (plan: Plan): number => Object.values(plan).reduce((sum, row) => sum + KINDS.reduce((s, k) => s + (row[k] ?? 0), 0), 0);
