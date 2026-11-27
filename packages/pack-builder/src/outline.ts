import { assignStableIds, normalizeText, similarity, slug } from "./ids";
import type { OutlineOutput } from "./schemas";
import type { Flag, OutlineConcept, PreviousBuild, Unit } from "./types";

/** A concept as the model listed it; the visual plan is optional for outlines made before it. */
type RawConcept = Omit<OutlineOutput["concepts"][number], "visual"> & { visual?: OutlineOutput["concepts"][number]["visual"] };

/** Titles at least this alike, inside one build, are the same concept said twice. */
const DUPLICATE_THRESHOLD = 0.85;

interface Group {
  title: string;
  summary: string;
  prerequisiteTitles: string[];
  refs: { sourceId: string; page?: number }[];
  batches: Set<number>;
  visual?: RawConcept["visual"];
  visualReason?: string;
  imageQuery?: string;
}

export interface MergeInput {
  /** The model's outline for each request, in reading order. */
  batches: { batchIndex: number; concepts: RawConcept[] }[];
  units: Unit[];
  /** Unit ids of each request. */
  batchUnits: string[][];
  maxConcepts: number;
  previous?: PreviousBuild;
}

/**
 * Turn the outlines of one or more requests into one list of concepts: duplicates merged, ids assigned (and kept
 * from a previous build where the title matches), prerequisites resolved to ids, loops broken, and the list put
 * in teaching order. Pure: the same input always gives the same output.
 */
export function mergeOutline(input: MergeInput): { concepts: OutlineConcept[]; flags: Flag[] } {
  const flags: Flag[] = [];
  const sourceIds = new Set(input.units.map((u) => u.sourceId));

  // 1. Merge the same concept found in more than one place.
  const groups: Group[] = [];
  for (const { batchIndex, concepts } of [...input.batches].sort((a, b) => a.batchIndex - b.batchIndex)) {
    for (const concept of concepts) {
      const key = normalizeText(concept.title);
      const existing = key ? groups.find((g) => normalizeText(g.title) === key || similarity(g.title, concept.title) >= DUPLICATE_THRESHOLD) : undefined;
      const refs = concept.sourceRefs.filter((r) => sourceIds.has(r.sourceId));
      if (existing) {
        existing.prerequisiteTitles.push(...concept.prerequisites);
        for (const ref of refs) if (!existing.refs.some((r) => r.sourceId === ref.sourceId && r.page === ref.page)) existing.refs.push(ref);
        existing.batches.add(batchIndex);
      } else {
        groups.push({
          title: concept.title,
          summary: concept.summary,
          prerequisiteTitles: [...concept.prerequisites],
          refs: [...refs],
          batches: new Set([batchIndex]),
          ...(concept.visual ? { visual: concept.visual } : {}),
          ...(concept.visualReason ? { visualReason: concept.visualReason } : {}),
          ...(concept.imageQuery ? { imageQuery: concept.imageQuery } : {}),
        });
      }
    }
  }

  // 2. Keep within the limit.
  let kept = groups;
  if (groups.length > input.maxConcepts) {
    kept = groups.slice(0, input.maxConcepts);
    flags.push({
      code: "outline-truncated",
      severity: "warning",
      step: "outline",
      message: `The material has ${groups.length} concepts; the first ${input.maxConcepts} were kept. Build the rest as a second pack.`,
      detail: { found: groups.length, kept: input.maxConcepts, leftOut: groups.slice(input.maxConcepts).map((g) => g.title) },
    });
  }

  // 3. Ids, stable across rebuilds.
  const ids = assignStableIds(
    kept,
    (g) => g.title,
    (input.previous?.concepts ?? []).map((c) => ({ id: c.id, text: c.title })),
    (g) => slug(g.title, "concept"),
  );

  // 4. Prerequisite titles to ids.
  const byTitle = new Map(kept.map((g, i) => [normalizeText(g.title), ids[i]!]));
  const prerequisites = new Map<string, Set<string>>();
  kept.forEach((group, i) => {
    const id = ids[i]!;
    const set = new Set<string>();
    for (const title of group.prerequisiteTitles) {
      let target = byTitle.get(normalizeText(title));
      if (!target) {
        const best = kept
          .map((g, j) => ({ id: ids[j]!, score: similarity(g.title, title) }))
          .filter((c) => c.score >= DUPLICATE_THRESHOLD)
          .sort((a, b) => b.score - a.score)[0];
        target = best?.id;
      }
      if (!target) {
        flags.push({ code: "prerequisite-dropped", severity: "info", step: "outline", targetId: id, message: `"${group.title}" lists "${title}" as a prerequisite, which is not a concept in this pack.`, detail: { prerequisite: title } });
      } else if (target !== id) {
        set.add(target);
      }
    }
    prerequisites.set(id, set);
  });

  // 5. Break loops: an edge back to a concept still being visited is removed.
  const mark = new Map<string, 1 | 2>();
  const titleOf = new Map(kept.map((g, i) => [ids[i]!, g.title]));
  const visit = (id: string) => {
    mark.set(id, 1);
    for (const target of [...(prerequisites.get(id) ?? [])]) {
      const m = mark.get(target);
      if (m === 1) {
        prerequisites.get(id)!.delete(target);
        flags.push({ code: "prerequisite-cycle", severity: "warning", step: "outline", targetId: id, message: `"${titleOf.get(id)}" and "${titleOf.get(target)}" listed each other as prerequisites; the link from the first to the second was removed.`, detail: { from: id, to: target } });
      } else if (m === undefined) {
        visit(target);
      }
    }
    mark.set(id, 2);
  };
  for (const id of ids) if (!mark.has(id)) visit(id);

  // 6. Teaching order: keep the model's order, but never put a concept before its prerequisites.
  const order: number[] = [];
  const placed = new Set<string>();
  const remaining = kept.map((_, i) => i);
  while (remaining.length > 0) {
    const at = remaining.findIndex((i) => [...(prerequisites.get(ids[i]!) ?? [])].every((p) => placed.has(p)));
    const [i] = remaining.splice(at < 0 ? 0 : at, 1);
    order.push(i!);
    placed.add(ids[i!]!);
  }

  // 7. The material that goes with each concept's section.
  const unitOrder = new Map(input.units.map((u, i) => [u.id, i]));
  const bySource = new Map<string, Unit[]>();
  for (const unit of input.units) bySource.set(unit.sourceId, [...(bySource.get(unit.sourceId) ?? []), unit]);
  const concepts = order.map((i): OutlineConcept => {
    const group = kept[i]!;
    const unitIds = new Set<string>();
    for (const ref of group.refs) {
      if (ref.page === undefined) continue;
      for (const unit of bySource.get(ref.sourceId) ?? []) {
        if (unit.pageFrom !== undefined && unit.pageTo !== undefined && unit.pageFrom <= ref.page && ref.page <= unit.pageTo) unitIds.add(unit.id);
      }
    }
    if (unitIds.size === 0) for (const b of group.batches) for (const id of input.batchUnits[b] ?? []) unitIds.add(id);
    return {
      id: ids[i]!,
      title: group.title,
      summary: group.summary,
      prerequisiteIds: [...(prerequisites.get(ids[i]!) ?? [])],
      sourceRefs: group.refs,
      // Reading order, whatever order the model listed the pages in.
      unitIds: [...unitIds].sort((a, b) => (unitOrder.get(a) ?? 0) - (unitOrder.get(b) ?? 0)),
      ...(group.visual ? { visual: group.visual } : {}),
      ...(group.visualReason ? { visualReason: group.visualReason } : {}),
      ...(group.imageQuery ? { imageQuery: group.imageQuery } : {}),
    };
  });
  return { concepts, flags };
}
