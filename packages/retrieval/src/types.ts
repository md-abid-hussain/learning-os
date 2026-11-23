import type { Passage } from "@learning-os/schema";

/**
 * The one retrieval interface (architecture.md section 6). P4 implements `Bm25Retriever` over the CPU worker; this package
 * ships the pure pieces that need no worker (whole-context, rerank composition) and an in-memory BM25 fake in
 * `@learning-os/retrieval/testing`, so screens and the tutor can be built and tested now.
 */

/** Which passages a search may return: those of these sources, or (absent) everything indexed. An empty list matches nothing. */
export interface Scope {
  sourceIds?: readonly string[];
}

export interface Hit {
  passage: Passage;
  /** Higher is better; comparable only within one result list. Zero for whole-context results, which are not ranked. */
  score: number;
}

export interface SearchOptions {
  scope?: Scope;
  /** How many hits to return at most. */
  k: number;
  signal?: AbortSignal;
}

export interface Retriever {
  /** Add passages; indexing the same passage id again replaces it (incremental). */
  index(passages: readonly Passage[]): Promise<void>;
  remove(ids: readonly string[]): Promise<void>;
  search(query: string, opts: SearchOptions): Promise<Hit[]>;
}

/** Puts candidates in the order that best answers the query (the Kernel `rerank` task, device first). May throw or return fewer hits. */
export type Reranker = (query: string, hits: readonly Hit[], signal?: AbortSignal) => Promise<readonly Hit[]>;

export const inScope = (passage: Passage, scope: Scope | undefined): boolean => !scope?.sourceIds || scope.sourceIds.includes(passage.sourceId);
