import { tokenize } from "@learning-os/kernel";
import type { Hit, Retriever } from "@learning-os/retrieval";
import type { Passage } from "@learning-os/schema";
import type { CourseMaterial } from "./material";

/**
 * A question about the course itself rather than its content: "what is this course about", "what is in unit 2", "give me an
 * overview", "what comes next". Those are answered from the course card, which a keyword search rarely finds (MD-511).
 */
export function isMetaQuestion(question: string): boolean {
  return /\b(this|the|my|our) (course|class|subject|syllabus|module)\b|\bcourse (about|cover|overview|outline)|\bunit\s*\d+\b|\b(overview|syllabus|outline|curriculum)\b|what (will|do|did|am) i (learn|study|cover)|what('?s| is| comes) next\b|\bhow many (units|lessons|concepts|topics)\b/i.test(question);
}

/**
 * The question in the course's own words (MD-511): every concept, unit or topic title that shares a word with the question.
 * A learner writes "the pyramid"; the course calls it "Project Testing Pyramid", and its passages are labelled with that title.
 * Null when nothing in the course's vocabulary adds a word the question does not already have.
 */
export function expandQuery(question: string, vocabulary: readonly string[]): string | null {
  const asked = new Set(tokenize(question));
  if (asked.size === 0) return null;
  const added: string[] = [];
  for (const phrase of vocabulary) {
    const terms = tokenize(phrase);
    if (terms.length === 0 || !terms.some((t) => asked.has(t))) continue;
    if (terms.every((t) => asked.has(t))) continue;
    added.push(phrase);
    if (added.length >= 6) break;
  }
  return added.length ? `${question} ${added.join(" ")}` : null;
}

/** Ranked lists merged by rank (reciprocal rank fusion): a passage near the top of either list comes near the top. */
export function fuseByRank(lists: readonly (readonly Hit[])[], k: number): Hit[] {
  const scores = new Map<string, { hit: Hit; score: number; first: number }>();
  let order = 0;
  for (const list of lists) {
    list.forEach((hit, rank) => {
      const entry = scores.get(hit.passage.id) ?? { hit, score: 0, first: order++ };
      entry.score += 1 / (60 + rank);
      scores.set(hit.passage.id, entry);
    });
  }
  return [...scores.values()]
    .sort((a, b) => b.score - a.score || a.first - b.first)
    .slice(0, k)
    .map((e) => ({ passage: e.hit.passage, score: e.score }));
}

/** Searches the question and its expansion in the course's words, and merges the two by rank. A reranker wraps this, so it runs once. */
export function expandingRetriever(base: Retriever, vocabulary: readonly string[]): Retriever {
  return {
    index: (p) => base.index(p),
    remove: (ids) => base.remove(ids),
    async search(query, opts) {
      const first = await base.search(query, opts);
      const expanded = expandQuery(query, vocabulary);
      if (!expanded) return first;
      return fuseByRank([first, await base.search(expanded, opts)], opts.k);
    },
  };
}

/** One summary per concept (the first passage under each title), for a question no search matched. */
export function summaryPassages(passages: readonly Passage[], k: number): Passage[] {
  const seen = new Set<string>();
  const out: Passage[] = [];
  for (const p of passages) {
    const key = `${p.sourceId}|${p.anchor ?? p.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
    if (out.length >= k) break;
  }
  return out;
}

/**
 * The passages for one tutor turn (MD-511): the retriever's best (the question and its expansion, merged); the course card
 * first for a question about the course; and, when nothing matched, the concepts' summaries instead of "(none matched)".
 */
export async function retrieveForTurn(input: { question: string; material: Pick<CourseMaterial, "passages" | "titles" | "card">; k: number; retriever: Retriever; signal?: AbortSignal }): Promise<Passage[]> {
  const { question, material, k } = input;
  if (k <= 0) return [];
  const ids = [...material.titles.keys()];
  let found = ids.length ? (await input.retriever.search(question, { k, scope: { sourceIds: ids }, signal: input.signal })).map((h) => h.passage) : [];
  const card = material.card;
  if (card && isMetaQuestion(question)) found = [card, ...found.filter((p) => p.id !== card.id)].slice(0, k);
  if (found.length > 0) return found;
  const content = material.passages.filter((p) => p.id !== card?.id);
  return [...(card ? [card] : []), ...summaryPassages(content, k)].slice(0, k);
}
