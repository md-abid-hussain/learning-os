/*
 * These two functions are injected into the page with `chrome.scripting.executeScript({ func })`, which sends their source
 * text to the tab. So each must be self-contained: no imports, no module variables, no helper outside its own body.
 */

/** Reads the page the learner asked about: visible text in reading order, without menus and page furniture. */
export function extractPage(): { url: string; title: string; text: string; headings: string[] } {
  const BLOCK = "p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th,dd,dt,figcaption,summary";
  const SKIP = "nav,header,footer,aside,form,script,style,noscript,template,svg,iframe,dialog,[role=navigation],[role=banner],[role=contentinfo],[aria-hidden=true],[hidden]";
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const roots = [...document.querySelectorAll<HTMLElement>("article,main,[role=main]")];
  const best = roots.sort((a, b) => (b.innerText?.length ?? 0) - (a.innerText?.length ?? 0))[0];
  const root: HTMLElement = best && (best.innerText?.length ?? 0) > 400 ? best : document.body;
  const paragraphs: string[] = [];
  const headings: string[] = [];
  for (const el of root.querySelectorAll<HTMLElement>(BLOCK)) {
    // A menu or footer inside the page is left out; a skip-container that wraps the whole root is not.
    const skipped = el.closest(SKIP);
    if (skipped && root.contains(skipped) && skipped !== root) continue;
    // Only the innermost block, so a list item that holds a paragraph is read once.
    if (el.querySelector(BLOCK)) continue;
    if (typeof el.checkVisibility === "function" && !el.checkVisibility()) continue;
    const text = norm(el.innerText ?? "");
    if (text.length < 2) continue;
    paragraphs.push(text);
    if (/^H[1-6]$/.test(el.tagName) && text.length < 300) headings.push(text);
  }
  let text = paragraphs.join("\n\n");
  if (text.length < 200) text = (root.innerText ?? "").split(/\n{2,}/).map(norm).filter(Boolean).join("\n\n");
  return { url: location.href.split("#")[0] ?? location.href, title: document.title, text: text.slice(0, 240_000), headings: headings.slice(0, 200) };
}

/**
 * Scrolls the page to a passage and marks it. The passage is found by its opening words, so the page may have changed a
 * little since it was captured. Returns whether it was found.
 */
export function showPassage(snippet: string): boolean {
  const needle = snippet.replace(/\s+/g, " ").trim().toLowerCase();
  if (!needle) return false;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  // Every text node is kept with where its text starts in one lower-cased string, so a hit maps back to a node and offset.
  // Whitespace is collapsed per node and a space is added between nodes, the same way the capture joined them.
  const nodes: { node: Text; start: number; map: number[] }[] = [];
  let hay = "";
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const node = n as Text;
    const parent = node.parentElement;
    if (!parent || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(parent.tagName)) continue;
    const map: number[] = [];
    let collapsed = "";
    let lastSpace = hay.length === 0 || hay.endsWith(" ");
    for (let i = 0; i < node.data.length; i += 1) {
      const ch = node.data[i]!;
      const space = /\s/.test(ch);
      if (space && lastSpace) continue;
      collapsed += space ? " " : ch.toLowerCase();
      map.push(i);
      lastSpace = space;
    }
    if (!collapsed) continue;
    nodes.push({ node, start: hay.length, map });
    hay += collapsed;
  }
  const at = hay.indexOf(needle);
  if (at < 0) return false;
  const locate = (pos: number, end: boolean) => {
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const entry = nodes[i]!;
      if (pos >= entry.start) {
        const local = pos - entry.start;
        const offset = local >= entry.map.length ? entry.node.data.length : end ? entry.map[Math.max(local - 1, 0)]! + 1 : entry.map[local]!;
        return { node: entry.node, offset };
      }
    }
    return null;
  };
  const from = locate(at, false);
  const to = locate(at + needle.length, true);
  if (!from || !to) return false;
  const range = document.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  (from.node.parentElement ?? document.body).scrollIntoView({ block: "center", behavior: "smooth" });
  const highlights = (CSS as unknown as { highlights?: { set(name: string, h: unknown): void; delete(name: string): void } }).highlights;
  const HighlightCtor = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (highlights && HighlightCtor) {
    highlights.set("learning-os-passage", new HighlightCtor(range));
    const style = document.createElement("style");
    style.textContent = "::highlight(learning-os-passage){background:#ffd54a;color:#111}";
    document.head.appendChild(style);
    setTimeout(() => {
      highlights.delete("learning-os-passage");
      style.remove();
    }, 6000);
  } else {
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
  return true;
}
