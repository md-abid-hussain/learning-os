import { catalogKey, catalogSlug, type CatalogKeyParts } from "@learning-os/schema";

/**
 * Matching a syllabus topic to a topic already in the catalog, on the device and without a model: the exact key first, then
 * the closest title of the same level and language in the subject's index ("Black-box testing" is "Black box testing
 * techniques"). Words that say nothing about the topic ("introduction", "basics", "and") are ignored, and a plural is the
 * same word. Close is strict on purpose: a wrong match would teach the wrong topic, a missed one only costs a build.
 */

const FILLER = new Set(["a", "an", "the", "and", "or", "of", "to", "in", "on", "for", "with", "into", "using", "your", "its", "introduction", "intro", "basics", "basic", "overview", "fundamentals", "fundamental", "essentials", "concepts", "principles", "understanding"]);

const stem = (w: string) => (w.length > 3 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

export function titleWords(title: string): Set<string> {
  return new Set(
    catalogSlug(title, 200)
      .split("-")
      .filter((w) => w && !FILLER.has(w))
      .map(stem),
  );
}

/** How alike two titles are, 0 to 1 (shared words over all words). */
export function titleSimilarity(a: string, b: string): number {
  const x = titleWords(a);
  const y = titleWords(b);
  if (x.size === 0 || y.size === 0) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared);
}

/**
 * How alike two topic titles are for reuse: their similarity, or 0.8 when one is the other plus one word ("Equivalence
 * partitioning" and "Equivalence partitioning techniques"), if the shorter has at least two words.
 */
export function topicScore(a: string, b: string): number {
  const x = titleWords(a);
  const y = titleWords(b);
  const [small, large] = x.size <= y.size ? [x, y] : [y, x];
  const contained = small.size >= 2 && large.size - small.size === 1 && [...small].every((w) => large.has(w));
  return Math.max(titleSimilarity(a, b), contained ? 0.8 : 0);
}

/** Close enough to reuse. */
export const MATCH_THRESHOLD = 0.75;

export interface TopicMatch {
  key: string;
  /** The catalog's title for it (shown when it differs from the syllabus's). */
  title: string;
  exact: boolean;
}

/** The catalog topic for a syllabus topic, from the subject's index; null when nothing is close enough. */
export function matchTopic(parts: CatalogKeyParts, index: ReadonlyMap<string, string>): TopicMatch | null {
  const exact = catalogKey(parts);
  const hit = index.get(exact);
  if (hit !== undefined) return { key: exact, title: hit, exact: true };
  const suffix = `~${parts.level}~${parts.language}`;
  let best: TopicMatch | null = null;
  let bestScore = 0;
  for (const [key, title] of index) {
    if (!key.endsWith(suffix)) continue;
    const score = topicScore(parts.title, title);
    if (score > bestScore || (score === bestScore && best && key < best.key)) {
      bestScore = score;
      best = { key, title, exact: false };
    }
  }
  return best && bestScore >= MATCH_THRESHOLD ? best : null;
}

/** For each topic, the first match under any of the subjects, in order (one index read per subject). */
export async function matchAcross(
  store: { match(topics: readonly CatalogKeyParts[]): Promise<(TopicMatch | null)[]> },
  subjects: readonly string[],
  topics: readonly Omit<CatalogKeyParts, "subject">[],
): Promise<(TopicMatch | null)[]> {
  const out: (TopicMatch | null)[] = topics.map(() => null);
  for (const subject of subjects) {
    if (out.every((m) => m)) break;
    const found = await store.match(topics.map((t) => ({ ...t, subject })));
    found.forEach((m, i) => {
      if (!out[i] && m) out[i] = m;
    });
  }
  return out;
}
