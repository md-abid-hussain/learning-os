import type { Pack } from "@learning-os/schema";
import type { PreviousBuild } from "./types";

/** 53-bit string hash (cyrb53). Not cryptographic: it only makes short, repeatable ids. */
export function hash53(text: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Eight base-36 characters. */
export function shortHash(text: string): string {
  return hash53(text).toString(36).padStart(8, "0").slice(-8);
}

/** Lower-case words with accents and punctuation removed, for comparing titles and stems. */
export function normalizeText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** A pack-schema id: lower-case letters, digits, `-` and `_`, starting with a letter or digit, at most 64. */
export function slug(text: string, fallback = "item", max = 48): string {
  const ascii = text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
  // A title in a script without Latin letters would slug to nothing: use a hash of the original instead.
  if (ascii) return ascii;
  return text.trim() ? `${fallback}-${shortHash(text)}` : fallback;
}

/** Make `base` unique among `taken` by adding -2, -3, ... Adds the result to `taken`. */
export function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base.slice(0, 60)}-${n}`;
  taken.add(id);
  return id;
}

function tokens(text: string): Set<string> {
  return new Set(normalizeText(text).split(" ").filter(Boolean));
}

/** The numbers in a text, as a sorted list: "Question 2 of 10" and "Question 3 of 10" are different items. */
function numbersOf(text: string): string {
  return (normalizeText(text).match(/\p{N}+/gu) ?? []).sort().join(",");
}

/** Jaccard similarity of the words of two strings, 0 to 1. */
export function similarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  return shared / (ta.size + tb.size - shared);
}

/** Titles this similar are taken to be the same concept in a rebuild. */
export const SAME_CONCEPT_THRESHOLD = 0.6;

/**
 * Give each new item an id, reusing the id of the best-matching item from the previous build.
 * Matching is one to one and greedy by similarity, so it does not depend on the order of the lists.
 * Items without a match get a fresh id from `fresh`, made unique among everything already taken.
 */
export function assignStableIds<T>(
  items: T[],
  text: (item: T) => string,
  previous: { id: string; text: string }[],
  fresh: (item: T) => string,
  taken: Set<string> = new Set(),
  threshold = SAME_CONCEPT_THRESHOLD,
): string[] {
  const pairs: { i: number; j: number; score: number }[] = [];
  items.forEach((item, i) => {
    previous.forEach((prev, j) => {
      const exact = normalizeText(text(item)) === normalizeText(prev.text);
      // Two stems that differ only in their numbers are different questions, however many words they share.
      if (!exact && numbersOf(text(item)) !== numbersOf(prev.text)) return;
      const score = exact ? 2 : similarity(text(item), prev.text);
      if (score >= threshold) pairs.push({ i, j, score });
    });
  });
  // Best matches first; ties broken by position so the result is deterministic.
  pairs.sort((a, b) => b.score - a.score || a.i - b.i || a.j - b.j);
  const matched: (string | undefined)[] = items.map(() => undefined);
  const usedPrevious = new Set<number>();
  for (const { i, j } of pairs) {
    if (matched[i] !== undefined || usedPrevious.has(j)) continue;
    matched[i] = previous[j]!.id;
    usedPrevious.add(j);
  }
  // Reserve every matched id before handing out fresh ones, so a fresh id cannot take one a later item reuses.
  for (const id of matched) if (id !== undefined) taken.add(id);
  return items.map((item, i) => matched[i] ?? uniqueId(fresh(item), taken));
}

/** The ids of a finished pack, for stable ids on a rebuild. */
export function previousFromPack(pack: Pack): PreviousBuild {
  return {
    packId: pack.id,
    concepts: pack.concepts.map((c) => ({ id: c.id, title: c.title })),
    questions: pack.questions.map((q) => ({ id: q.id, conceptIds: q.conceptIds, stem: q.stem })),
  };
}

/** JSON with object keys in sorted order, so equal data always gives equal text. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return v;
  });
}

export async function sha256Hex(data: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
