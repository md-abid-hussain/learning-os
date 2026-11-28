/**
 * The visual plan (C15, ADR-006 amended Nov 28). The outline marks each concept `none`, `diagram`, `image` or `chart`, with
 * a reason. Most concepts get none. A freely licensed picture is looked for first for `image`; a diagram is generated only
 * for `diagram` and `chart`, or for an `image` that found no picture, and never more than `MAX_GENERATED_DIAGRAMS` a unit.
 */
export type VisualKind = "none" | "diagram" | "image" | "chart";

export const VISUAL_KINDS: readonly VisualKind[] = ["none", "diagram", "image", "chart"];

/** Generated diagrams per unit, at most. */
export const MAX_GENERATED_DIAGRAMS = 3;

/** Who made a picture and under which licence: shown with it wherever it appears. */
export interface ImageCredit {
  author: string;
  /** The licence's short name: "CC BY-SA 4.0", "Public domain". */
  license: string;
  licenseUrl?: string;
  /** The picture's page (on Wikimedia Commons). */
  source: string;
}

export interface FoundImage {
  /** An https address of the picture, sized for a page. */
  url: string;
  /** What the picture shows, for a learner who cannot see it. */
  alt: string;
  credit: ImageCredit;
}

export interface ImageQuery {
  /** Short search words for the picture, from the outline. */
  query: string;
  conceptTitle: string;
  subject: string;
}

/**
 * Finds a freely licensed picture for a concept (the app searches Wikimedia Commons). Not an AI call. Best effort: a miss,
 * an error or an abort means no picture, and the builder may draw a diagram instead.
 */
export interface ImageFinder {
  find(query: ImageQuery, signal?: AbortSignal): Promise<FoundImage | undefined>;
}

/**
 * Which concepts get a generated diagram: the ones marked `diagram` or `chart` first, then `image` concepts that found no
 * picture, each in teaching order, at most `cap` in all.
 */
export function pickGenerated<T extends { id: string; visual?: VisualKind }>(concepts: readonly T[], noPicture: ReadonlySet<string>, cap = MAX_GENERATED_DIAGRAMS): T[] {
  const marked = concepts.filter((c) => c.visual === "diagram" || c.visual === "chart");
  const fallback = concepts.filter((c) => c.visual === "image" && noPicture.has(c.id));
  return [...marked, ...fallback].slice(0, Math.max(0, cap));
}
