import { describe, expect, it } from "vitest";
import { keepPunctuationWithMath } from "./keepPunctuation";

const math = { type: "element", tagName: "span", properties: { className: ["katex"] }, children: [] };
const text = (value: string) => ({ type: "text", value });
const run = (children: unknown[]) => {
  const tree = { type: "root", children: [{ type: "element", tagName: "p", children }] } as never;
  keepPunctuationWithMath()(tree);
  return (tree as { children: { children: { type: string; tagName?: string; value?: string; children?: { type: string; value?: string }[] }[] }[] }).children[0]!.children;
};

describe("punctuation after an inline formula", () => {
  it("wraps the formula and the punctuation together and keeps the rest of the text", () => {
    const out = run([text("so "), math, text(". It works!")]);
    expect(out).toHaveLength(3);
    expect(out[1]!.tagName).toBe("span");
    expect(out[1]!.children!.map((c) => c.type)).toEqual(["element", "text"]);
    expect(out[1]!.children![1]!.value).toBe(".");
    expect(out[2]!.value).toBe(" It works!");
  });
  it("leaves a formula followed by a word or nothing alone", () => {
    expect(run([math, text(" and more")])).toHaveLength(2);
    expect(run([math])).toHaveLength(1);
  });
  it("takes a run of punctuation and drops no text when only punctuation follows", () => {
    const out = run([math, text("),")]);
    expect(out).toHaveLength(1);
    expect(out[0]!.children![1]!.value).toBe("),");
  });
});
