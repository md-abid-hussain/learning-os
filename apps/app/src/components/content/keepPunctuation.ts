/**
 * A rehype plugin that keeps the punctuation that follows an inline formula on the formula's line. The formula is its own
 * inline box, so a line can break between it and the full stop after it, leaving ". It works!" alone at the start of the next
 * line. The formula and the punctuation are wrapped together in a nowrap span (the span is as wide as the formula and a
 * character or two, so it can never make a line overflow).
 */
interface HNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: { className?: string[] | string; style?: string };
  children?: HNode[];
}

const PUNCT = /^[.,;:!?)\]}%]+/;
const isInlineMath = (n: HNode): boolean => {
  if (n.type !== "element" || n.tagName !== "span") return false;
  const cls = n.properties?.className;
  const list = Array.isArray(cls) ? cls : typeof cls === "string" ? cls.split(/\s+/) : [];
  return list.includes("katex");
};

function walk(node: HNode): void {
  const kids = node.children;
  if (!kids) return;
  for (let i = 0; i < kids.length; i += 1) {
    const kid = kids[i]!;
    if (isInlineMath(kid)) {
      const next = kids[i + 1];
      const match = next?.type === "text" && next.value ? PUNCT.exec(next.value) : null;
      if (next && match) {
        const rest = next.value!.slice(match[0].length);
        const wrapped: HNode = { type: "element", tagName: "span", properties: { className: ["whitespace-nowrap"] }, children: [kid, { type: "text", value: match[0] }] };
        kids.splice(i, 2, wrapped, ...(rest ? [{ type: "text", value: rest }] : []));
      }
    } else {
      walk(kid);
    }
  }
}

export function keepPunctuationWithMath() {
  return (tree: HNode) => walk(tree);
}
