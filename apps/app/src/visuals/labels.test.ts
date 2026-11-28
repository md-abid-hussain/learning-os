// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { mermaidConfigFor } from "./blocks/MermaidView";
import { boxLabelSize, longestWord, MERMAID_WRAP, mermaidLabels, wrappingWidthFor } from "./labels";

// jsdom has no layout: measure text at about 8 px a character, close to Geist at 16 px, so Mermaid's own wrapping runs.
const proto = SVGElement.prototype as unknown as Record<string, unknown>;
proto.getComputedTextLength = function (this: SVGElement) {
  return (this.textContent ?? "").length * 8;
};
proto.getBBox = function (this: SVGElement) {
  return { x: 0, y: 0, width: (this.textContent ?? "").length * 8, height: 20 };
};

/** The diagram from the owner's report (Software testing strategy, concept 1), where Mermaid split two words. */
const REPORTED = [
  "flowchart TD",
  "    A[Constraint: 11 Days, 1 Builder] --> B[Focus on High-Impact Failures]",
  "    B --> C3[3. Cross-Workspace Data Leaks]",
  "    A --> D[Separate Logic from Non-Deterministic AI]",
].join("\n");
const LONG_WORD = "Supercalifragilisticexpialidociousnessly";

/** Each label's lines as Mermaid drew them. */
async function drawnLines(source: string): Promise<string[][]> {
  const { default: mermaid } = await import("mermaid");
  mermaid.initialize(mermaidConfigFor(source));
  const { svg } = await mermaid.render(`labels${Math.random().toString(36).slice(2)}`, source);
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  return [...doc.querySelectorAll("g.node text")].map((t) => [...t.querySelectorAll("tspan.text-outer-tspan")].map((s) => (s.textContent ?? "").trim()));
}

describe("diagram labels never split a word (MD-512)", () => {
  it("reads the label text out of Mermaid node and edge syntax", () => {
    expect(mermaidLabels('flowchart LR\n  A[One two] -->|edge words| B(Round)\n  B --> C{Choice?}\n  C --> D["Quoted<br/>text"]')).toEqual(["One two", "edge words", "Round", "Choice?", "Quoted text"]);
    expect(longestWord("Separate Logic from Non-Deterministic AI")).toBe("Non-Deterministic");
  });

  it("keeps the usual width for ordinary labels and widens it for a word that would not fit", () => {
    expect(wrappingWidthFor(REPORTED)).toBe(MERMAID_WRAP);
    expect(wrappingWidthFor(`flowchart TD\n  A[${LONG_WORD}]`)).toBeGreaterThanOrEqual(LONG_WORD.length * 8);
  });

  it("wraps the reported diagram only at spaces", async () => {
    const labels = await drawnLines(REPORTED);
    expect(labels.length).toBe(4);
    for (const lines of labels) {
      const words = lines.join(" ").split(/\s+/);
      for (const word of ["Cross-Workspace", "Non-Deterministic", "High-Impact", "Constraint:"]) {
        if (lines.join(" ").includes(word.slice(0, 5))) expect(words).toContain(word);
      }
    }
    expect(labels.flat()).not.toContain("Cross-Workspa");
  }, 30000);

  it("keeps a long single word whole on one line", async () => {
    const lines = await drawnLines(`flowchart TD\n  A[${LONG_WORD}] --> B[A ${LONG_WORD} here]`);
    for (const label of lines) expect(label.join(" ").split(/\s+/)).toContain(LONG_WORD);
  }, 30000);

  it("steps a fixed-width HTML box's text down for a long word, and keeps 13 px otherwise", () => {
    expect(boxLabelSize("Cross-Workspace Data Leaks")).toBe("text-small");
    // A hyphen is a place the browser may break, so each part counts on its own.
    expect(boxLabelSize("Electroencephalography-Pneumonia")).toBe("text-caption");
    expect(boxLabelSize(LONG_WORD)).toBe("text-[11px] leading-[14px]");
  });
});
