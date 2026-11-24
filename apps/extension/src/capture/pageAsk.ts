import { Bm25Index, rerankCandidates, type Kernel } from "@learning-os/kernel";
import type { Passage } from "@learning-os/schema";
import { ASK_PASSAGES, askTask, labelPassages, readCitations, type Answered, type Sent } from "../../../app/src/features/library/lib/ask";
import { chunkText } from "../../../app/src/workers/text";
import type { Capture } from "./types";

export { ASK_PASSAGES, askTask, labelPassages, readCitations };
export type { Answered, Sent };

/** A captured page cut into passages of about 120 to 200 words, the same way the app cuts a source (same ids for the same text). */
export function passagesOf(capture: Pick<Capture, "id" | "text">): Passage[] {
  return chunkText(`cap-${capture.id}`, capture.text);
}

export interface PageIndex {
  passages: Passage[];
  search(query: string, limit: number): { passage: Passage; score: number }[];
}

/** BM25 over the passages, held in the panel's memory. */
export function indexPage(passages: readonly Passage[]): PageIndex {
  const byId = new Map(passages.map((p) => [p.id, p]));
  const index = new Bm25Index(passages.map((p) => ({ id: p.id, text: p.text })));
  return {
    passages: [...passages],
    search: (query, limit) => index.search(query, limit).flatMap((h) => (byId.has(h.doc.id) ? [{ passage: byId.get(h.doc.id)!, score: h.score }] : [])),
  };
}

/**
 * The words that find a passage on the page again: the start of its first paragraph, cut at a word end. A passage can run
 * over several paragraphs, and the page has no passage boundaries, so the opening of the first one is what can be matched.
 */
export function snippetOf(passage: Pick<Passage, "text">, max = 90): string {
  const first = passage.text.split(/\n{2,}/)[0]!.replace(/\s+/g, " ").trim();
  if (first.length <= max) return first;
  const cut = first.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), 20));
}

/** A short excerpt for a result row: the sentence of the passage that holds the most query words. */
export function excerptOf(passage: Pick<Passage, "text">, query: string, max = 160): string {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  const sentences = passage.text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/);
  let best = sentences[0] ?? "";
  let bestScore = -1;
  for (const s of sentences) {
    const lower = s.toLowerCase();
    const score = words.reduce((n, w) => n + (lower.includes(w) ? 1 : 0), 0);
    if (score > bestScore) {
      best = s;
      bestScore = score;
    }
  }
  return best.length <= max ? best : `${best.slice(0, max).trimEnd()}…`;
}

/** Candidates for the question: BM25, then the Kernel's device rerank of the top few. A failed rerank leaves the BM25 order. */
export async function retrieve(index: PageIndex, kernel: Kernel | null, question: string, signal?: AbortSignal): Promise<Passage[]> {
  const found = index.search(question, 10).map((h) => h.passage);
  if (!kernel || found.length < 2) return found.slice(0, ASK_PASSAGES);
  try {
    const result = await rerankCandidates(
      kernel,
      question,
      found.map((p) => ({ id: p.id, text: p.text.slice(0, 600) })),
      { signal, privacy: "device-only" },
    );
    const byId = new Map(found.map((p) => [p.id, p]));
    const ordered = result.ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
    const rest = found.filter((p) => !ordered.includes(p));
    return [...ordered, ...rest].slice(0, ASK_PASSAGES);
  } catch {
    if (signal?.aborted) throw new DOMException("aborted", "AbortError");
    return found.slice(0, ASK_PASSAGES);
  }
}
