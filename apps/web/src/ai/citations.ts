import type { GroundingSource, GroundingSupport } from "@learning-os/kernel";

/** What a source is called in a chip's name and in the list: its title, else its host, else its address. Plain text only. */
export function sourceLabel(source: GroundingSource): string {
  const title = source.title?.replace(/[\u0000-\u001f\[\]()"<>]/g, " ").replace(/\s+/g, " ").trim();
  if (title) return title.slice(0, 90);
  try {
    return new URL(source.uri).hostname;
  } catch {
    return "Source";
  }
}

/** Only web addresses are ever made into links. */
export const isWebUri = (uri: string): boolean => /^https?:\/\//i.test(uri);

/** The id the numbered source list gives source `n` (1-based), which a chip links to. */
export const sourceAnchor = (n: number): string => `source-${n}`;

const MOST_CHIPS_PER_STRETCH = 3;

/**
 * Put numbered chips into a grounded answer, as Markdown links to the numbered source list. The model's own text never
 * carries source numbers (the prompt forbids it); the numbers come from the search grounding, which says which stretch of
 * the answer each source backs. Its offsets are UTF-8 bytes, so they are converted to text positions first.
 */
export function withCitations(text: string, sources: readonly GroundingSource[], supports: readonly GroundingSupport[]): string {
  if (!sources.length || !supports.length) return text;
  const bytes = new TextEncoder().encode(text);
  const decoder = new TextDecoder();
  const inserts = new Map<number, number[]>();
  for (const support of supports) {
    const end = Math.min(Math.max(0, Math.trunc(support.end)), bytes.length);
    const at = decoder.decode(bytes.subarray(0, end)).length;
    const wanted = support.sources.filter((index) => Number.isInteger(index) && index >= 0 && index < sources.length && isWebUri(sources[index]!.uri));
    if (!wanted.length) continue;
    const have = inserts.get(at) ?? [];
    for (const index of wanted) if (!have.includes(index)) have.push(index);
    inserts.set(at, have);
  }
  let out = "";
  let from = 0;
  for (const at of [...inserts.keys()].sort((a, b) => a - b)) {
    const indices = inserts.get(at)!.slice(0, MOST_CHIPS_PER_STRETCH).sort((a, b) => a - b);
    out += text.slice(from, at);
    out += indices.map((index) => ` [${index + 1}](#${sourceAnchor(index + 1)} "Source ${index + 1}: ${sourceLabel(sources[index]!)}")`).join("");
    from = at;
  }
  return out + text.slice(from);
}
