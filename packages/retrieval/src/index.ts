import type { Passage } from "@learning-os/schema";
import { inScope, type Hit, type Retriever, type Reranker, type Scope, type SearchOptions } from "./types";

export * from "./types";

/** Candidates handed to the reranker; the Kernel's `RERANK_MAX_CANDIDATES` is 10. */
export const RERANK_CANDIDATES = 10;

/**
 * `Bm25RerankRetriever`: BM25 for candidates, then a rerank of the top few. A failed or empty rerank leaves the BM25 order,
 * which is always a usable answer (architecture.md section 6). Works over any `Retriever` as its base.
 */
export function createRerankRetriever(base: Retriever, rerank: Reranker, candidates = RERANK_CANDIDATES): Retriever {
  return {
    index: (p) => base.index(p),
    remove: (ids) => base.remove(ids),
    async search(query, opts) {
      const found = await base.search(query, { ...opts, k: Math.max(opts.k, candidates) });
      const head = found.slice(0, candidates);
      let ordered: readonly Hit[] = head;
      try {
        const reranked = await rerank(query, head, opts.signal);
        // Only trust an answer that is a reordering of the candidates: same passages, none added.
        const ids = new Set(head.map((h) => h.passage.id));
        const seen = new Set<string>();
        const valid = reranked.filter((h) => ids.has(h.passage.id) && !seen.has(h.passage.id) && seen.add(h.passage.id));
        if (valid.length > 0) {
          const rest = head.filter((h) => !seen.has(h.passage.id));
          ordered = [...valid, ...rest];
        }
      } catch (error) {
        if (opts.signal?.aborted) throw error;
      }
      return [...ordered, ...found.slice(candidates)].slice(0, opts.k);
    },
  };
}

/**
 * `WholeContextRetriever`: no ranking. Returns every passage of the scope, source by source in reading order, up to a token
 * cap. For the cloud, whose long context takes the whole course, so retrieval can be skipped.
 */
export interface WholeContextRetriever extends Retriever {
  /** All passages in scope up to `maxTokens`, and whether anything was left out. */
  all(scope: Scope | undefined, maxTokens: number): { passages: Passage[]; tokens: number; truncated: boolean };
}

export function createWholeContextRetriever(): WholeContextRetriever {
  const store = new Map<string, Passage>();
  const ordered = (scope: Scope | undefined) =>
    [...store.values()].filter((p) => inScope(p, scope)).sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : a.ord - b.ord));
  return {
    async index(passages) {
      for (const p of passages) store.set(p.id, p);
    },
    async remove(ids) {
      for (const id of ids) store.delete(id);
    },
    async search(_query: string, opts: SearchOptions) {
      return ordered(opts.scope)
        .slice(0, opts.k)
        .map((passage): Hit => ({ passage, score: 0 }));
    },
    all(scope, maxTokens) {
      const passages: Passage[] = [];
      let tokens = 0;
      let truncated = false;
      for (const p of ordered(scope)) {
        if (tokens + p.tokens > maxTokens) {
          truncated = true;
          break;
        }
        passages.push(p);
        tokens += p.tokens;
      }
      return { passages, tokens, truncated };
    },
  };
}
