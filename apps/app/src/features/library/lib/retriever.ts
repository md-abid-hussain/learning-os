import { createRerankRetriever, type Hit, type Retriever, type Reranker } from "@learning-os/retrieval";
import { rerankCandidates, type Kernel } from "@learning-os/kernel";
import { db } from "@/data/db";
import { cpu } from "@/workers/cpu";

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

let loaded: Promise<number> | null = null;

/** Loads every stored passage into the worker's index, once per page load (later changes are indexed as they happen). */
export function ensureIndexed(): Promise<number> {
  loaded ??= (async () => {
    const all = await db.passages.toArray();
    await bm25Retriever.index(all);
    return all.length;
  })();
  return loaded;
}

/** BM25 for candidates, then the Kernel's device rerank of the top few; a failed or refused rerank leaves the BM25 order. */
export function rerankingRetriever(kernel: Kernel | null): Retriever {
  if (!kernel) return bm25Retriever;
  const rerank: Reranker = async (query, hits, signal) => {
    const result = await rerankCandidates(
      kernel,
      query,
      hits.map((h) => ({ id: h.passage.id, text: h.passage.text.slice(0, 600) })),
      { signal, privacy: "device-only" },
    );
    const byId = new Map(hits.map((h) => [h.passage.id, h]));
    return result.ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  };
  return createRerankRetriever(bm25Retriever, rerank);
}
