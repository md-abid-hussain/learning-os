import { Bm25Index } from "@learning-os/kernel";
import type { Passage } from "@learning-os/schema";
import { inScope, type Hit, type Retriever, type Reranker } from "./types";

/** An in-memory BM25 retriever (the Kernel's `Bm25Index`), rebuilt on each change. The real one runs in the CPU worker (P4). */
export function createFakeRetriever(initial: readonly Passage[] = []): Retriever & { size(): number } {
  const store = new Map<string, Passage>(initial.map((p) => [p.id, p]));
  let index: Bm25Index<{ id: string; text: string }> | null = null;
  const build = () => (index ??= new Bm25Index([...store.values()].map((p) => ({ id: p.id, text: p.text }))));
  return {
    size: () => store.size,
    async index(passages) {
      for (const p of passages) store.set(p.id, p);
      index = null;
    },
    async remove(ids) {
      for (const id of ids) store.delete(id);
      index = null;
    },
    async search(query, opts) {
      if (opts.signal?.aborted) throw new DOMException("aborted", "AbortError");
      const hits: Hit[] = [];
      // Search everything, then filter by scope, so a narrow scope still gets its best matches.
      for (const h of build().search(query, store.size)) {
        const passage = store.get(h.doc.id);
        if (passage && inScope(passage, opts.scope)) hits.push({ passage, score: h.score });
        if (hits.length >= opts.k) break;
      }
      return hits;
    },
  };
}

/** A reranker that reverses the candidates, so a test can see it ran; or throws when told to. */
export const reverseReranker: Reranker = async (_q, hits) => [...hits].reverse();
export const failingReranker: Reranker = async () => {
  throw new Error("rerank failed");
};

/** A passage for tests: about `words` words, id derived from source and ord. */
export function fakePassage(sourceId: string, ord: number, text: string): Passage {
  return { id: `${sourceId}-${ord}`, sourceId, ord, text, tokens: Math.max(1, Math.ceil(text.length / 4)) };
}
