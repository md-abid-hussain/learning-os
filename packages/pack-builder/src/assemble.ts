import {
  DiagramSchema,
  PACK_SCHEMA_VERSION,
  PackSchema,
  QuestionSchema,
  WorkedExampleSchema,
  type Pack,
} from "@learning-os/schema";
import { assignStableIds, normalizeText, shortHash, similarity, slug, uniqueId } from "./ids";
import type { SectionQuestion } from "./schemas";
import type { BuildState, Flag } from "./types";

type PackQuestion = Pack["questions"][number];

/** A concept needs at least this many distinct key points to carry any; fewer and teach-back derives its own from the text. */
export const MIN_KEY_POINTS = 3;
const MAX_KEY_POINTS = 5;

/** The model's key points, cleaned: trimmed, capped in length, no repeats or near-repeats (words), none that is just the summary. */
export function cleanKeyPoints(points: readonly string[] | undefined, summary: string): string[] {
  const out: string[] = [];
  for (const raw of points ?? []) {
    const point = raw.replace(/\s+/g, " ").trim().slice(0, 240);
    if (!point || normalizeText(point).length < 4) continue;
    if (similarity(point, summary) >= 0.8) continue;
    if (out.some((kept) => similarity(kept, point) >= 0.7)) continue;
    out.push(point);
    if (out.length === MAX_KEY_POINTS) break;
  }
  return out;
}

const MAX_SEARCH_QUESTIONS = 6;
const MAX_ALSO_CALLED = 5;

/**
 * The model's search terms, cleaned: trimmed, one line, capped in length, no repeats (by their words) and nothing that only
 * repeats the concept's title. Questions keep their question mark. Absent when nothing useful is left, so old and new packs
 * read the same way.
 */
export function cleanSearchTerms(questions: readonly string[] | undefined, alsoCalled: readonly string[] | undefined, title: string): { questions: string[]; alsoCalled: string[] } | undefined {
  const seen = new Set([normalizeText(title)]);
  const keep = (raw: string, max: number) => {
    const term = raw.replace(/\s+/g, " ").trim().slice(0, max);
    const key = normalizeText(term);
    if (key.length < 3 || seen.has(key)) return null;
    seen.add(key);
    return term;
  };
  const q = (questions ?? []).flatMap((raw) => keep(raw, 200) ?? []).slice(0, MAX_SEARCH_QUESTIONS);
  const a = (alsoCalled ?? []).flatMap((raw) => keep(raw, 80) ?? []).slice(0, MAX_ALSO_CALLED);
  return q.length || a.length ? { questions: q, alsoCalled: a } : undefined;
}

/** Match "B", "b.", "(B)" or "B) text" to the option it points at, so a letter answer still counts as that option. */
function matchOption(answer: string, options: string[]): string | undefined {
  const norm = (s: string) => normalizeText(s);
  const exact = options.find((o) => o === answer) ?? options.find((o) => norm(o) === norm(answer));
  if (exact) return exact;
  // Only a bare letter ("B", "b.", "(B)") or a letter label before the text ("B) ...") counts. "A rise in heart rate"
  // starts with a letter too but is not one, and must never turn into option A.
  const letter = /^\(?([A-Za-z])\)?[.:]?$/.exec(answer.trim()) ?? /^\(?([A-Za-z])[).:]\s/.exec(answer.trim());
  if (letter) {
    const index = letter[1]!.toUpperCase().charCodeAt(0) - 65;
    if (index >= 0 && index < options.length) return options[index];
  }
  return undefined;
}

function toPackQuestion(question: SectionQuestion): { question: Omit<PackQuestion, "id" | "conceptIds">; normalised: boolean } {
  const options = question.type === "mcq" ? question.options : undefined;
  const answer = options ? (matchOption(question.answer, options) ?? question.answer) : question.answer;
  const normalised = options !== undefined && answer !== question.answer;
  return { normalised, question: {
    type: question.type,
    stem: question.stem,
    ...(options ? { options } : {}),
    answer,
    hintLadder: question.hintLadder,
    ...(question.rubric
      ? { rubric: { criteria: question.rubric.criteria.map((c, i) => ({ id: `c${i + 1}`, description: c.description, marks: c.marks })) } }
      : {}),
  } };
}

const issuesOf = (error: { issues: { path: PropertyKey[]; message: string }[] }) =>
  error.issues.slice(0, 5).map((i) => `${i.path.map(String).join(".") || "(root)"}: ${i.message}`);

export type AssembleResult = { ok: true; pack: Pack; flags: Flag[] } | { ok: false; flags: Flag[]; reason: string };

/**
 * Build the pack from the finished sections, diagrams and (unchanged) answers. Ids are stable: reused from the
 * previous build where the concept title or question stem matches, otherwise derived from the content, so
 * a rebuild of the same material gives the same ids. Anything that fails the pack schema is dropped and flagged;
 * a pack that fails as a whole is not produced.
 */
export function assemblePack(state: BuildState): AssembleResult {
  const flags: Flag[] = [];
  const { options } = state;
  const done = state.outline.filter((c) => state.sections[c.id]?.status === "done" && state.sections[c.id]?.data);
  if (done.length === 0) {
    const flag: Flag = { code: "validation-failed", severity: "error", step: "assemble", message: "No section finished, so there is nothing to put in a pack." };
    return { ok: false, flags: [flag], reason: flag.message };
  }
  const included = new Set(done.map((c) => c.id));

  const concepts: Pack["concepts"] = done.map((concept) => {
    const section = state.sections[concept.id]!.data!;
    const prerequisites = concept.prerequisiteIds.filter((id) => included.has(id));
    for (const id of concept.prerequisiteIds.filter((p) => !included.has(p))) {
      flags.push({ code: "prerequisite-dropped", severity: "warning", step: "assemble", targetId: concept.id, message: `"${concept.title}" needs a concept that did not build, so that link was removed.`, detail: { prerequisite: id } });
    }
    return {
      id: concept.id,
      title: concept.title,
      summary: concept.summary,
      prerequisites,
      ...(cleanKeyPoints(section.keyPoints, concept.summary).length >= MIN_KEY_POINTS ? { keyPoints: cleanKeyPoints(section.keyPoints, concept.summary) } : {}),
      ...(cleanSearchTerms(section.questionsAnswered, section.alsoCalled, concept.title) ? { searchTerms: cleanSearchTerms(section.questionsAnswered, section.alsoCalled, concept.title)! } : {}),
      explanations: section.explanations,
      sourceRefs: concept.sourceRefs,
    };
  });

  const takenQuestionIds = new Set<string>();
  const questions: Pack["questions"] = [];
  const workedExamples: Pack["workedExamples"] = [];
  const takenExampleIds = new Set<string>();
  for (const concept of done) {
    const section = state.sections[concept.id]!.data!;
    const base = concept.id.slice(0, 40);

    const earlier = (options.previous?.questions ?? []).filter((q) => q.conceptIds.includes(concept.id)).map((q) => ({ id: q.id, text: q.stem }));
    const ids = assignStableIds(section.questions, (q) => q.stem, earlier, (q) => `${base}-q-${shortHash(normalizeText(q.stem))}`, takenQuestionIds);
    section.questions.forEach((raw, index) => {
      const converted = toPackQuestion(raw);
      const candidate = { id: ids[index]!, conceptIds: [concept.id], ...converted.question };
      if (converted.normalised) {
        flags.push({ code: "answer-key-normalised", severity: "info", step: "assemble", targetId: ids[index], message: `A multiple-choice answer in "${concept.title}" was written as a letter or in different words and was matched to its option. Check it.`, detail: { written: raw.answer, option: converted.question.answer } });
      }
      // The profile decides which kinds of question the subject has; a kind it asks for none of is left out.
      if (options.profile.questionMix[raw.type] === 0) {
        flags.push({ code: "question-dropped", severity: "info", step: "assemble", targetId: ids[index], message: `A ${raw.type} question in "${concept.title}" was left out because the ${options.profile.name} profile does not use that kind.` });
        return;
      }
      const parsed = QuestionSchema.safeParse(candidate);
      if (parsed.success) questions.push(parsed.data);
      else flags.push({ code: "question-dropped", severity: "warning", step: "assemble", targetId: ids[index], message: `A question in "${concept.title}" was left out because it was not valid.`, detail: { issues: issuesOf(parsed.error) } });
    });

    section.workedExamples.forEach((raw) => {
      const id = uniqueId(`${base}-we-${shortHash(normalizeText(raw.problem))}`, takenExampleIds);
      const parsed = WorkedExampleSchema.safeParse({ id, conceptIds: [concept.id], problem: raw.problem, steps: raw.steps });
      if (parsed.success) workedExamples.push(parsed.data);
      else flags.push({ code: "worked-example-dropped", severity: "warning", step: "assemble", targetId: id, message: `A worked example in "${concept.title}" was left out because it was not valid.`, detail: { issues: issuesOf(parsed.error) } });
    });
  }

  const diagrams: Pack["diagrams"] = [];
  for (const concept of done) {
    const record = state.diagrams[concept.id];
    if (record?.status !== "done" || !record.format || !record.content || !record.alt) continue;
    const parsed = DiagramSchema.safeParse({ id: `${concept.id.slice(0, 48)}-diagram`, conceptId: concept.id, format: record.format, content: record.content, alt: record.alt, ...(record.credit ? { credit: record.credit } : {}) });
    // A picture without its credit is never shown: its licence asks for the author and licence beside it.
    if (record.format === "image" && !record.credit) continue;
    if (parsed.success) diagrams.push(parsed.data);
  }

  const candidate = {
    schemaVersion: PACK_SCHEMA_VERSION,
    id: options.packId ?? options.previous?.packId ?? slug(options.title, "pack"),
    title: options.title,
    subjectProfile: options.profile.id,
    ...(options.subject ? { subject: options.subject } : {}),
    level: options.level,
    language: options.language,
    concepts,
    questions,
    workedExamples,
    diagrams,
  };
  const parsed = PackSchema.safeParse(candidate);
  if (!parsed.success) {
    const issues = issuesOf(parsed.error);
    flags.push({ code: "validation-failed", severity: "error", step: "assemble", message: "The pack did not pass validation, so it cannot be published.", detail: { issues } });
    return { ok: false, flags, reason: issues.join("; ") };
  }
  return { ok: true, pack: parsed.data, flags };
}
