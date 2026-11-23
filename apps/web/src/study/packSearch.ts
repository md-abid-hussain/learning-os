import { Bm25Index, isAmbiguous, rerankCandidates, searchPassages, type CodePassage, type Kernel, type RankedBy, type RerankResult, type SearchDoc, type SearchHit } from "@learning-os/kernel";
import type { Pack, Question } from "@learning-os/schema";
import { packPassages, passagesForQuestion } from "./passages";

/**
 * Search over one pack (MD: pack search). BM25 in code finds the candidates, offline and at once; when a Kernel is given, a
 * model may then put the best few in order (device first, see `rerank` in the handoff policy). Without a model, or when none
 * can run, the BM25 order is the answer.
 */

export type PackDocKind = "concept" | "passage" | "question" | "example";

export interface PackDoc extends SearchDoc {
  kind: PackDocKind;
  conceptId: string;
}

/** Every searchable piece of a pack. Answer keys are not indexed: a search must not be a way to read them. */
export function packDocs(pack: Pick<Pack, "concepts" | "questions" | "workedExamples">): PackDoc[] {
  const docs: PackDoc[] = [];
  for (const concept of pack.concepts) {
    const points = concept.keyPoints?.length ? ` ${concept.keyPoints.join(" ")}` : "";
    docs.push({ id: concept.id, kind: "concept", conceptId: concept.id, label: concept.title, text: `${concept.summary}${points}` });
  }
  for (const passage of packPassages(pack)) docs.push({ id: passage.id, kind: "passage", conceptId: passage.id.split("#")[0]!, label: passage.label, text: passage.text });
  for (const q of pack.questions) {
    docs.push({ id: `q:${q.id}`, kind: "question", conceptId: q.conceptIds[0]!, text: [q.stem, ...(q.type === "mcq" ? (q.options ?? []) : [])].join(" ") });
  }
  for (const w of pack.workedExamples) docs.push({ id: `w:${w.id}`, kind: "example", conceptId: w.conceptIds[0]!, text: [w.problem, ...w.steps].join(" ") });
  return docs;
}

// The index of a pack is kept with the pack: built when the pack is first read on this device, and found again by what the
// pack says (a pack saved again with changes gets a new index; an unchanged one keeps its own).
const KEPT = new Map<string, Bm25Index<PackDoc>>();
const MAX_KEPT = 12;

function fingerprint(pack: object): string {
  const text = JSON.stringify(pack);
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return `${text.length}:${h.toString(36)}`;
}

export function getPackIndex(pack: Pick<Pack, "id" | "concepts" | "questions" | "workedExamples">): Bm25Index<PackDoc> {
  const key = `${pack.id}|${fingerprint(pack)}`;
  const kept = KEPT.get(key);
  if (kept) {
    KEPT.delete(key);
    KEPT.set(key, kept);
    return kept;
  }
  const index = new Bm25Index(packDocs(pack));
  KEPT.set(key, index);
  if (KEPT.size > MAX_KEPT) KEPT.delete(KEPT.keys().next().value!);
  return index;
}

/** Build the index now, so the first search is instant. Never throws. */
export function warmPackIndex(pack: Pick<Pack, "id" | "concepts" | "questions" | "workedExamples">): void {
  try {
    getPackIndex(pack);
  } catch {
    // A search that needs it builds it again.
  }
}

/** Candidates handed to a re-rank: the short list the policy asks for. */
export const RERANK_CANDIDATES = 8;

export interface PackSearchOptions {
  limit?: number;
  kinds?: readonly PackDocKind[];
  /** With a Kernel the best few are re-ranked by a model; without one (or offline) the BM25 order stands. */
  kernel?: Kernel | null;
  signal?: AbortSignal;
  /** A pack built from notes that stay on the device: its text never goes to the cloud, not even to be ranked. */
  privacy?: "device-only";
}

export interface PackSearchResult {
  hits: SearchHit<PackDoc>[];
  rankedBy: RankedBy;
  why?: RerankResult["why"];
}

/** The words a trace line says for who ranked the results. */
export const RANKED_TEXT: Record<RankedBy, string> = {
  search: "found by search",
  device: "found by search, ranked on this device",
  cloud: "found by search, ranked in the cloud",
};

/** Search a pack. The order is the model's when one re-ranked it; every hit is still one BM25 found. */
export async function searchPack(pack: Pick<Pack, "id" | "concepts" | "questions" | "workedExamples" | "builtOn">, query: string, options: PackSearchOptions = {}): Promise<PackSearchResult> {
  const limit = options.limit ?? 3;
  const kinds = options.kinds ? new Set(options.kinds) : null;
  const index = getPackIndex(pack);
  // Ask for more than the kinds filter will keep, since the index holds all four kinds.
  const found = index.search(query, kinds ? index.size : Math.max(limit, RERANK_CANDIDATES)).filter((h) => !kinds || kinds.has(h.doc.kind));
  const candidates = found.slice(0, Math.max(limit, RERANK_CANDIDATES));
  if (!options.kernel || candidates.length < 2) return { hits: candidates.slice(0, limit), rankedBy: "search", ...(candidates.length < 2 ? { why: "too-few" as const } : {}) };
  const privacy = options.privacy ?? (pack.builtOn === "device" ? "device-only" : undefined);
  const ranked = await rerankCandidates(
    options.kernel,
    query,
    candidates.map((h) => ({ id: h.doc.id, ...(h.doc.label ? { label: h.doc.label } : {}), text: h.doc.text })),
    { ...(options.signal ? { signal: options.signal } : {}), ...(privacy ? { privacy } : {}) },
  );
  const byId = new Map(candidates.map((h) => [h.doc.id, h]));
  const hits = ranked.ids.flatMap((id) => byId.get(id) ?? []).slice(0, limit);
  return { hits, rankedBy: ranked.rankedBy, ...(ranked.why ? { why: ranked.why } : {}) };
}

// ------------------------------------------------------------------ the passage for a hint or a mark

/**
 * The passage a hint or a mark should lean on. The Kernel already picks one by BM25 from the passages it is given. When the top
 * two are close (a tie a word-count cannot settle) and a model can run, the model chooses between them, and the chosen
 * passage alone is handed on, marked with who ranked it so the trace can say so. Otherwise all the passages are returned and the
 * Kernel's own BM25 pick stands. Never throws.
 */
export async function chooseQuestionPassages(
  kernel: Kernel | null | undefined,
  pack: Pick<Pack, "concepts" | "builtOn">,
  question: Pick<Question, "stem" | "conceptIds">,
  signal?: AbortSignal,
): Promise<CodePassage[]> {
  const own = passagesForQuestion(pack, question);
  if (!kernel || own.length < 2) return own;
  const hits = searchPassages(question.stem, own, RERANK_CANDIDATES);
  if (!isAmbiguous(hits.map((h) => h.score))) return own;
  const ranked = await rerankCandidates(
    kernel,
    question.stem,
    hits.map((h) => h.passage),
    { ...(signal ? { signal } : {}), ...(pack.builtOn === "device" ? { privacy: "device-only" as const } : {}) },
  );
  if (ranked.rankedBy === "search") return own;
  const best = hits.find((h) => h.passage.id === ranked.ids[0])?.passage;
  return best ? [{ ...best, rankedBy: ranked.rankedBy }] : own;
}
