import { createRerankRetriever, type Hit, type Retriever, type Reranker } from "@learning-os/retrieval";
import { rerankCandidates, type Kernel } from "@learning-os/kernel";
import { cpu } from "@/workers/cpu";
import { expandingRetriever } from "@/features/tutor/lib/retrieve";

/** BM25 in the CPU worker: indexing and search never block the UI. Hits carry their passages. */
export const bm25Retriever: Retriever = {
  async index(passages) {
    await cpu("bm25Index", { passages: [...passages] });
  },
  async remove(ids) {
    await cpu("bm25Remove", { ids: [...ids] });
  },
  async search(query, opts) {
    if (opts.signal?.aborted) throw new DOMException("aborted", "AbortError");
    const hits = await cpu("bm25Search", { query, k: opts.k, sourceIds: opts.scope?.sourceIds ? [...opts.scope.sourceIds] : undefined });
    return hits.map((h): Hit => ({ passage: h.passage, score: h.score }));
  },
};

/** The Kernel's device rerank of a few candidates; a failed or refused rerank leaves the BM25 order. */
function deviceReranker(kernel: Kernel): Reranker {
  return async (query, hits, signal) => {
    const result = await rerankCandidates(
      kernel,
      query,
      hits.map((h) => ({ id: h.passage.id, text: h.passage.text.slice(0, 600) })),
      { signal, privacy: "device-only" },
    );
    const byId = new Map(hits.map((h) => [h.passage.id, h]));
    return result.ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  };
}

/**
 * BM25 for candidates, then the Kernel's device rerank of the top few. With a course's vocabulary, the question is also searched
 * in the course's own words and the two lists are merged before the one rerank (MD-511).
 */
export function rerankingRetriever(kernel: Kernel | null, vocabulary: readonly string[] = []): Retriever {
  const base = vocabulary.length ? expandingRetriever(bm25Retriever, vocabulary) : bm25Retriever;
  return kernel ? createRerankRetriever(base, deviceReranker(kernel)) : base;
}
