import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isWebUri, sourceLabel, withCitations } from "./citations";

const sources = [
  { uri: "https://example.org/a", title: "Heart failure overview" },
  { uri: "https://example.org/b", title: "Cardiac output" },
  { uri: "javascript:alert(1)", title: "Bad" },
];
const bytes = (s: string) => new TextEncoder().encode(s).length;

describe("withCitations", () => {
  it("puts numbered chips after the stretch each source backs, with the source named for a screen reader", () => {
    const text = "Venous return sets preload. Preload sets stroke volume.";
    const out = withCitations(text, sources, [
      { end: bytes("Venous return sets preload."), sources: [0] },
      { end: bytes(text), sources: [0, 1] },
    ]);
    expect(out).toBe(
      'Venous return sets preload. [1](#source-1 "Source 1: Heart failure overview") Preload sets stroke volume. [1](#source-1 "Source 1: Heart failure overview") [2](#source-2 "Source 2: Cardiac output")',
    );
  });

  it("reads offsets as UTF-8 bytes, so accents and symbols do not shift the chips", () => {
    const text = "Café: the heart pumps 5 L/min — about 70 mL per beat.";
    const end = bytes("Café: the heart pumps 5 L/min — about 70 mL per beat.");
    const out = withCitations(text, sources, [{ end: bytes("Café: the heart pumps 5 L/min —"), sources: [1] }, { end, sources: [0] }]);
    expect(out.startsWith("Café: the heart pumps 5 L/min — [2](")).toBe(true);
    expect(out.endsWith('[1](#source-1 "Source 1: Heart failure overview")')).toBe(true);
  });

  it("ignores sources that do not exist or are not web links, and returns the text as it was when nothing is left", () => {
    const text = "One claim.";
    expect(withCitations(text, sources, [{ end: 10, sources: [2, 9, -1] }])).toBe(text);
    expect(withCitations(text, [], [{ end: 10, sources: [0] }])).toBe(text);
    expect(withCitations(text, sources, [])).toBe(text);
  });

  it("never lets a source title break out of the link", () => {
    const evil = [{ uri: "https://example.org/x", title: 'Bad") [click](https://evil.example "x' }];
    const out = withCitations("A.", evil, [{ end: 2, sources: [0] }]);
    expect(out.match(/\]\(/g)).toHaveLength(1);
    expect(out.match(/"/g)).toHaveLength(2);
  });

  it("property: stripping the chips gives back the original text, whatever the offsets", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "grapheme", maxLength: 80 }),
        fc.array(fc.record({ end: fc.integer({ min: -5, max: 400 }), sources: fc.array(fc.integer({ min: -1, max: 3 }), { maxLength: 4 }) }), { maxLength: 6 }),
        (text, supports) => {
          const out = withCitations(text, sources, supports);
          const stripped = out.replace(/ \[\d+\]\(#source-\d+ "[^"]*"\)/g, "");
          expect(stripped).toBe(text);
        },
      ),
    );
  });
});

describe("source helpers", () => {
  it("labels a source by title, else host", () => {
    expect(sourceLabel({ uri: "https://example.org/a", title: "  Heart  basics " })).toBe("Heart basics");
    expect(sourceLabel({ uri: "https://example.org/a" })).toBe("example.org");
  });
  it("only web addresses are links", () => {
    expect(isWebUri("https://x.org")).toBe(true);
    expect(isWebUri("javascript:alert(1)")).toBe(false);
    expect(isWebUri("//x.org")).toBe(false);
  });
});
