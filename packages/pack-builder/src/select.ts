import { normalizeText } from "./ids";
import type { OutlineConcept, Unit } from "./types";

const words = (text: string) => new Set(normalizeText(text).split(" ").filter((w) => w.length > 2));

/**
 * The units that go with one section, within a byte budget. When all of the concept's units fit, they all go.
 * When they do not (a long text, or a PDF the outline could not tie to pages), taking the first ones would give
 * every concept of that source the same opening pages. Text units are ranked by the words they share with the
 * concept; units with no text (pages, PDF parts) are taken from a window that starts where the concept sits in the
 * outline. The result is in reading order, and the same input always gives the same result.
 */
export function selectUnits(opts: {
  concept: Pick<OutlineConcept, "title" | "summary" | "unitIds">;
  /** Position of the concept in the outline, 0-based, and how many concepts there are. */
  index: number;
  total: number;
  units: Pick<Unit, "id" | "bytes">[];
  budget: number;
  textOf: (unitId: string) => string | undefined;
}): string[] {
  const byId = new Map(opts.units.map((u) => [u.id, u]));
  const ids = opts.concept.unitIds.filter((id) => byId.has(id));
  const size = (id: string) => byId.get(id)?.bytes ?? 0;
  if (ids.reduce((n, id) => n + size(id), 0) <= opts.budget) return ids;

  const want = words(`${opts.concept.title} ${opts.concept.summary}`);
  const score = (id: string) => {
    const text = opts.textOf(id);
    if (text === undefined) return 0;
    let hit = 0;
    for (const w of words(text)) if (want.has(w)) hit += 1;
    return hit;
  };
  const start = Math.min(ids.length - 1, Math.floor((opts.index / Math.max(1, opts.total)) * ids.length));
  // Best-matching first; with no text signal, nearest to the window start first.
  const ranked = ids
    .map((id, position) => ({ id, position, score: score(id) }))
    .sort((a, b) => b.score - a.score || Math.abs(a.position - start) - Math.abs(b.position - start) || a.position - b.position);

  const chosen = new Set<string>();
  let used = 0;
  for (const { id } of ranked) {
    const bytes = size(id);
    if (chosen.size > 0 && used + bytes > opts.budget) continue;
    chosen.add(id);
    used += bytes;
  }
  return ids.filter((id) => chosen.has(id));
}
