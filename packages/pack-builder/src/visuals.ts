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

/** Hosts a free picture may be shown from: Wikimedia Commons' image hosts and Openverse's thumbnails. The page's CSP lists the same. */
export const PICTURE_HOSTS: readonly string[] = ["upload.wikimedia.org", "thumb.wikimedia.org", "api.openverse.org"];

/** An https address on one of the picture hosts. */
export function isPictureUrl(url: unknown): url is string {
  if (typeof url !== "string" || url.length > 1000) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && PICTURE_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

/** A picture's credit, checked (it may come from other people's builds through the shared catalog). */
export function checkCredit(value: unknown): ImageCredit | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const text = (x: unknown, max: number) => (typeof x === "string" && x.trim() && x.length <= max ? x.trim() : undefined);
  const https = (x: unknown) => (typeof x === "string" && /^https:\/\/[^\s]+$/.test(x) && x.length <= 500 ? x : undefined);
  const author = text(v.author, 200);
  const license = text(v.license, 80);
  const source = https(v.source);
  if (!author || !license || !source) return undefined;
  const licenseUrl = typeof v.licenseUrl === "string" && /^https?:\/\/[^\s]+$/.test(v.licenseUrl) && v.licenseUrl.length <= 300 ? v.licenseUrl : undefined;
  return { author, license, source, ...(licenseUrl ? { licenseUrl } : {}) };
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
