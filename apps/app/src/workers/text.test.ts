import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { chunkText, htmlToText } from "./text";

const para = (n: number, seed = "word") => Array.from({ length: n }, (_, i) => `${seed}${i}`).join(" ") + ".";

describe("htmlToText", () => {
  it("keeps the article, drops scripts, styles and page furniture, and decodes entities", () => {
    const html = `<html><head><style>p{}</style></head><body><nav>Menu</nav><article><h1>Title &amp; more</h1><p>First&nbsp;para.</p><script>alert(1)</script><p>Second.</p></article><footer>Footer</footer></body></html>`;
    expect(htmlToText(html)).toBe("Title & more\n\nFirst para.\n\nSecond.");
  });
  it("never leaves a tag or script text behind", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const out = htmlToText(`<body><p>${s.replace(/[<>]/g, "")}</p><script>EVIL()</script></body>`);
        expect(out).not.toContain("EVIL");
        expect(out).not.toMatch(/<\/?[a-z]/i);
      }),
    );
  });
});

describe("chunkText", () => {
  it("makes passages of about 120 to 200 words", () => {
    const text = [para(90), para(90), para(90), para(90), para(90)].join("\n\n");
    const passages = chunkText("src1", text);
    expect(passages.length).toBeGreaterThan(1);
    for (const p of passages.slice(0, -1)) {
      const w = p.text.split(/\s+/).length;
      expect(w).toBeGreaterThanOrEqual(90);
      expect(w).toBeLessThanOrEqual(200);
    }
  });
  it("splits a very long paragraph and a very long sentence instead of exceeding the limit", () => {
    const passages = chunkText("s", para(700));
    expect(passages.length).toBeGreaterThanOrEqual(4);
    for (const p of passages) expect(p.text.split(/\s+/).length).toBeLessThanOrEqual(200);
  });
  it("gives the same ids for the same source and different ids for different text", () => {
    const a = chunkText("s", para(150));
    const b = chunkText("s", para(150));
    const c = chunkText("s", para(150, "other"));
    expect(a.map((p) => p.id)).toEqual(b.map((p) => p.id));
    expect(a[0]!.id).not.toBe(c[0]!.id);
  });
  it("keeps every word, in order, with numbered passages (property)", () => {
    fc.assert(
      fc.property(fc.array(fc.array(fc.stringMatching(/^[a-z]{1,8}$/), { minLength: 1, maxLength: 120 }), { minLength: 1, maxLength: 8 }), (paras) => {
        const text = paras.map((w) => w.join(" ")).join("\n\n");
        const passages = chunkText("s", text);
        expect(passages.flatMap((p) => p.text.split(/\s+/))).toEqual(text.split(/\s+/));
        expect(passages.map((p) => p.ord)).toEqual(passages.map((_, i) => i));
        expect(new Set(passages.map((p) => p.id)).size).toBe(passages.length);
      }),
    );
  });
  it("returns nothing for empty text", () => {
    expect(chunkText("s", "  \n\n ")).toEqual([]);
  });
});
