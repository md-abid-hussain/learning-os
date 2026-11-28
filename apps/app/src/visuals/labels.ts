/**
 * Diagram labels wrap only between words (MD-512): a box is never allowed to cut "Non-Deterministic" into "Non-Determinis" and
 * "tic". Mermaid cuts any word wider than its wrapping width letter by letter, so the width is raised to fit the longest word;
 * HTML boxes of a fixed width step their font down for a word that would not fit at the normal size.
 */

/** Mermaid's default flowchart label width, in px. Labels wrap at spaces within it. */
export const MERMAID_WRAP = 200;
/** A generous width per character of Mermaid's 16 px label text (Geist measures about 7.2 px), so the estimate never falls short. */
const MERMAID_CHAR_PX = 9;
const MERMAID_PAD_PX = 16;

/** The text inside Mermaid node and edge labels: `[..]`, `(..)`, `{..}`, `".."` and `|..|`, with markup and entities left out. */
export function mermaidLabels(source: string): string[] {
  const labels: string[] = [];
  for (const m of source.matchAll(/"([^"\n]*)"|\[([^\]\n]*)\]|\(([^()\n]*)\)|\{([^{}\n]*)\}|\|([^|\n]*)\|/g)) {
    const text = m.slice(1).find((g) => g !== undefined) ?? "";
    labels.push(text.replace(/^"|"$/g, "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/&\w+;|#\w+;/g, " "));
  }
  return labels;
}

/** The longest run of characters with no space in it: the widest thing a label can never break. */
export function longestWord(text: string): string {
  return text.split(/\s+/).reduce((a, b) => (b.length > a.length ? b : a), "");
}

/** The wrapping width for one diagram: the default, or wider when a single word needs more, so no word is ever split. */
export function wrappingWidthFor(source: string): number {
  const longest = Math.max(0, ...mermaidLabels(source).map((l) => longestWord(l).length));
  return Math.max(MERMAID_WRAP, Math.ceil(longest * MERMAID_CHAR_PX + MERMAID_PAD_PX));
}

/**
 * The text size for a label in a fixed 184 px HTML box (flow blocks, the concept map): the normal 13 px, or a step down when
 * its longest word would not fit. The browser wraps at spaces and after hyphens, so hyphenated parts count on their own.
 */
export function boxLabelSize(label: string): "text-small" | "text-caption" | "text-[11px] leading-[14px]" {
  const longest = label.split(/\s+|(?<=-)/).reduce((n, w) => Math.max(n, w.length), 0);
  return longest <= 20 ? "text-small" : longest <= 23 ? "text-caption" : "text-[11px] leading-[14px]";
}
