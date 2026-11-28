import { describe, expect, it } from "vitest";
import Markdown from "react-markdown";
import { renderToStaticMarkup } from "react-dom/server";
import { SAFE_MARKDOWN } from "./markdown";

const html = (text: string) => renderToStaticMarkup(<Markdown {...SAFE_MARKDOWN}>{text}</Markdown>);

describe("model output in the panel", () => {
  it("formulas between dollar signs become MathML, not raw LaTeX", () => {
    const out = html("Schwedler's theorem: $dQ/dx = -q$, so the shear falls under a load.");
    expect(out).toContain("<math");
    expect(out).not.toContain("$dQ");
  });

  it("bullet lists stay lists", () => {
    const out = html("Main ideas:\n\n- one\n- two");
    expect(out).toMatch(/<ul>\s*<li>one<\/li>\s*<li>two<\/li>\s*<\/ul>/);
  });

  it("a half-finished formula while the answer streams in is shown as written, and nothing throws", () => {
    expect(() => html("The relation $M = \\frac{w")).not.toThrow();
    expect(() => html("Bad: $\\frac{1}{$")).not.toThrow();
  });

  it("no remote images, no links, and no macros that fetch or navigate", () => {
    const out = html("![x](https://evil.example/p.png) [click](https://evil.example) $\\href{https://evil.example}{x}$");
    expect(out).not.toContain("<img");
    expect(out).not.toMatch(/<a[\s>]/);
    expect(out).not.toContain("evil.example/p.png");
    expect(out).not.toMatch(/href="https:\/\/evil/);
  });
});
