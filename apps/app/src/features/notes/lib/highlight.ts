/*
 * Find a saved highlight's words in the reader and paint them with the CSS Custom Highlight API, which marks text without
 * changing the reader's markup. Whitespace is compared loosely: a selection's text and the page's text differ in line breaks.
 */

/** A DOM range over the first place `quote` appears inside `root`, or null when the words are not there (another level, an edited pack). */
export function findTextRange(root: Node, quote: string): Range | null {
  const wanted = quote.replace(/\s+/g, " ").trim();
  if (!wanted || !root.ownerDocument && !(root instanceof Document)) return null;
  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  // The page's text with whitespace runs collapsed, and for each character where it came from.
  let flat = "";
  const from: { node: Text; offset: number }[] = [];
  let lastSpace = true;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const text = node.data;
    for (let i = 0; i < text.length; i++) {
      const space = /\s/.test(text[i]!);
      if (space && lastSpace) continue;
      flat += space ? " " : text[i];
      from.push({ node, offset: i });
      lastSpace = space;
    }
    // Separate blocks: text nodes from different elements are treated as if a space sat between them.
    if (!lastSpace) {
      flat += " ";
      from.push({ node, offset: text.length });
      lastSpace = true;
    }
  }
  const at = flat.indexOf(wanted);
  if (at < 0) return null;
  const start = from[at]!;
  const end = from[at + wanted.length - 1]!;
  const range = doc.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, Math.min(end.offset + 1, end.node.data.length));
  return range;
}

interface HighlightLike {
  add(range: Range): void;
  clear(): void;
}
type HighlightRegistry = { get(name: string): HighlightLike | undefined; set(name: string, value: HighlightLike): void; delete(name: string): void };

/** Paint `ranges` under `name` (replacing what was painted before). Returns how to clear it. No-op where the browser has no Highlight API. */
export function paintRanges(name: string, ranges: Range[]): () => void {
  const registry = (globalThis as { CSS?: { highlights?: HighlightRegistry } }).CSS?.highlights;
  const Ctor = (globalThis as { Highlight?: new (...ranges: Range[]) => HighlightLike }).Highlight;
  if (!registry || !Ctor) return () => {};
  const paint = new Ctor(...ranges);
  registry.set(name, paint);
  return () => {
    if (registry.get(name) === paint) registry.delete(name);
  };
}
