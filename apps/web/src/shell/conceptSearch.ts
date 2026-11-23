import { Bm25Index, isAmbiguous, rerankCandidates, type Kernel, type RankedBy, type SearchDoc } from "@learning-os/kernel";
import { learnPath } from "@/study/paths";
import type { CatalogConcept, CatalogPack } from "./intents";

/**
 * Search the concepts of every pack on this device (the palette, and "related concepts" on Snap & Solve). BM25 finds them in
 * code, offline and at once. When the best two are close and a Kernel is given, a model puts the top few in order: the
 * device first, the cloud only if the device cannot and the policy and connection allow it. With none able to run, the BM25
 * order stands.
 */

export interface ConceptHit {
  pack: CatalogPack;
  concept: CatalogConcept;
  /** Where the learner goes to read it. */
  to: string;
}

interface ConceptDoc extends SearchDoc {
  pack: CatalogPack;
  concept: CatalogConcept;
}

const indexes = new WeakMap<readonly CatalogPack[], Bm25Index<ConceptDoc>>();

function indexOf(catalog: readonly CatalogPack[]): Bm25Index<ConceptDoc> {
  let index = indexes.get(catalog);
  if (!index) {
    index = new Bm25Index(catalog.flatMap((pack) => pack.concepts.map((concept): ConceptDoc => ({ id: `${pack.packId}/${concept.id}`, label: concept.title, text: concept.summary ?? "", pack, concept }))));
    indexes.set(catalog, index);
  }
  return index;
}

const toHit = (doc: ConceptDoc): ConceptHit => ({ pack: doc.pack, concept: doc.concept, to: learnPath(doc.pack.base, doc.concept.id) });

const CANDIDATES = 6;

export interface ConceptSearch {
  hits: ConceptHit[];
  rankedBy: RankedBy;
}

/** The BM25 order alone: instant, no model. */
export function searchConceptsLocal(query: string, catalog: readonly CatalogPack[], limit = 5): ConceptHit[] {
  return indexOf(catalog)
    .search(query, limit)
    .map((h) => toHit(h.doc));
}

export async function searchConcepts(
  query: string,
  catalog: readonly CatalogPack[],
  options: { limit?: number; kernel?: Kernel | null; signal?: AbortSignal; /** Never let the text leave this device, whoever's pack it is. */ deviceOnly?: boolean } = {},
): Promise<ConceptSearch> {
  const limit = options.limit ?? 5;
  const found = indexOf(catalog).search(query, Math.max(limit, CANDIDATES));
  const plain: ConceptSearch = { hits: found.slice(0, limit).map((h) => toHit(h.doc)), rankedBy: "search" };
  if (!options.kernel || !isAmbiguous(found.map((h) => h.score))) return plain;
  const deviceOnly = options.deviceOnly || found.some((h) => h.doc.pack.deviceBuilt);
  const ranked = await rerankCandidates(
    options.kernel,
    query,
    found.map((h) => ({ id: h.doc.id, label: h.doc.label ?? "", text: h.doc.text })),
    { ...(options.signal ? { signal: options.signal } : {}), ...(deviceOnly ? { privacy: "device-only" as const } : {}) },
  );
  if (ranked.rankedBy === "search") return plain;
  const byId = new Map(found.map((h) => [h.doc.id, h.doc]));
  return { hits: ranked.ids.flatMap((id) => byId.get(id) ?? []).slice(0, limit).map(toHit), rankedBy: ranked.rankedBy };
}
