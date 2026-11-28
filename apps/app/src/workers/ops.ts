import { Bm25Index } from "@learning-os/kernel";
import type { Passage } from "@learning-os/schema";
import { layoutFlow } from "@/visuals/flowLayout";
import { chunkText, htmlToText } from "./text";

/** The BM25 index lives in whichever thread runs the ops (the worker, or the main thread as a fallback). It holds passages, not the learner's own data. */
const store = new Map<string, Passage>();
let index: Bm25Index<{ id: string; text: string; label?: string }> | null = null;
// The anchor (a concept's title, a heading) is the label: the index counts a word in it twice (MD-511).
const built = () => (index ??= new Bm25Index([...store.values()].map((p) => ({ id: p.id, text: p.text, ...(p.anchor ? { label: p.anchor } : {}) }))));

export interface SearchInput {
  query: string;
  k: number;
  /** Only passages of these sources. Absent: everything indexed. An empty list matches nothing. */
  sourceIds?: readonly string[];
}

/** What the CPU worker can do. Plain data in, plain data out: the same table runs in the worker and, as a fallback, on the main thread. */
export const ops = {
  chunk: (p: { sourceId: string; text: string }) => chunkText(p.sourceId, p.text),
  htmlToText: (p: { html: string }) => htmlToText(p.html),
  layout: (p: Parameters<typeof layoutFlow>[0]) => layoutFlow(p),
  bm25Index: (p: { passages: Passage[] }) => {
    for (const passage of p.passages) store.set(passage.id, passage);
    index = null;
    return store.size;
  },
  bm25Remove: (p: { ids: string[] }) => {
    for (const id of p.ids) store.delete(id);
    index = null;
    return store.size;
  },
  bm25Clear: () => {
    store.clear();
    index = null;
    return 0;
  },
  bm25Size: () => store.size,
  bm25Search: (p: SearchInput): { passage: Passage; score: number }[] => {
    if (p.sourceIds && p.sourceIds.length === 0) return [];
    const allowed = p.sourceIds ? new Set(p.sourceIds) : null;
    const out: { passage: Passage; score: number }[] = [];
    // Search everything, then filter by scope, so a narrow scope still gets its best matches.
    for (const hit of built().search(p.query, store.size)) {
      const passage = store.get(hit.doc.id);
      if (passage && (!allowed || allowed.has(passage.sourceId))) out.push({ passage, score: hit.score });
      if (out.length >= p.k) break;
    }
    return out;
  },
} as const;

export type Ops = typeof ops;
export type OpName = keyof Ops;
export type OpInput<K extends OpName> = Parameters<Ops[K]>[0];
export type OpOutput<K extends OpName> = ReturnType<Ops[K]>;
