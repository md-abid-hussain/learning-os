import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { Bm25Index, tokenize, type SearchDoc } from "./search";

const docs: SearchDoc[] = [
  { id: "a", label: "Photosynthesis", text: "Plants turn light, water and carbon dioxide into glucose and oxygen." },
  { id: "b", label: "Respiration", text: "Cells release energy from glucose using oxygen." },
  { id: "c", label: "Quadratic equations", text: "Solve ax² + bx + c = 0 with the quadratic formula x = (-b ± √(b² - 4ac)) / 2a." },
  { id: "d", label: "Integration", text: "The integral ∫ f(x) dx is the area under a curve." },
  { id: "e", label: "光合作用", text: "植物利用阳光把水和二氧化碳变成葡萄糖。" },
  { id: "f", label: "प्रकाश संश्लेषण", text: "पौधे सूर्य के प्रकाश से भोजन बनाते हैं।" },
];
const index = new Bm25Index(docs);
const top = (q: string) => index.search(q, 3).map((h) => h.doc.id);

describe("tokenize", () => {
  it("lower-cases, drops stop words and stems plurals", () => {
    expect(tokenize("The Reflections of RATIOS")).toEqual(["reflection", "ratio"]);
  });
  it("keeps maths symbols, variables, numbers and folds superscripts", () => {
    expect(tokenize("x² + √ 2")).toEqual(["x2", "√", "2"]);
    expect(tokenize("H₂O")).toEqual(["h2o"]);
    expect(tokenize("∫ f(x)")).toEqual(["∫", "f", "x"]);
  });
  it("folds full-width digits and ligatures", () => {
    expect(tokenize("ﬁnd １２")).toEqual(["find", "12"]);
  });
  it("splits unspaced scripts into characters and pairs", () => {
    expect(tokenize("光合作用")).toEqual(["光", "合", "作", "用", "光合", "合作", "作用"]);
  });
  it("keeps non-Latin words", () => {
    expect(tokenize("प्रकाश संश्लेषण").length).toBeGreaterThan(0);
  });
  it("never throws and returns non-empty strings", () => {
    fc.assert(fc.property(fc.string(), (s) => tokenize(s).every((t) => typeof t === "string" && t.length > 0)));
  });
});

describe("Bm25Index", () => {
  it("finds the right document for words, symbols and other scripts", () => {
    expect(top("how do plants make glucose")[0]).toBe("a");
    expect(top("quadratic formula")[0]).toBe("c");
    expect(top("area under the curve ∫")[0]).toBe("d");
    expect(top("光合作用")[0]).toBe("e");
    expect(top("प्रकाश")[0]).toBe("f");
  });
  it("leaves out documents that match nothing and handles empty input", () => {
    expect(index.search("zebra")).toEqual([]);
    expect(index.search("")).toEqual([]);
    expect(new Bm25Index([]).search("anything")).toEqual([]);
    expect(index.search("glucose", 0)).toEqual([]);
  });
  it("lets a title hit outrank a passing mention", () => {
    expect(top("respiration")[0]).toBe("b");
  });
  it("ignores a second document with the same id", () => {
    expect(new Bm25Index([...docs, { id: "a", text: "glucose glucose glucose" }]).size).toBe(docs.length);
  });
  it("survives a round trip through JSON with the same ranking", () => {
    const again = Bm25Index.fromJSON(JSON.parse(JSON.stringify(index)))!;
    for (const q of ["glucose", "oxygen energy", "quadratic", "∫"]) expect(again.search(q)).toEqual(index.search(q));
    expect(Bm25Index.fromJSON({ v: 2 })).toBeNull();
    expect(Bm25Index.fromJSON(null)).toBeNull();
  });

  it("finds nothing for a query made only of stop words, so ties cannot be tested with one", () => {
    expect(tokenize("all")).toEqual([]);
    expect(new Bm25Index([{ id: "d0", text: "all filler words here" }]).search("all")).toEqual([]);
  });

  describe("properties", () => {
    // A generated word must be a search term: stop words ("all", "the") are dropped on purpose, so a query of one finds nothing.
    const word = fc.stringMatching(/^[a-z]{3,8}$/).filter((w) => tokenize(w).length > 0);
    const doc = fc.record({ label: word, text: fc.array(word, { minLength: 1, maxLength: 20 }).map((w) => w.join(" ")) });
    const corpus = fc.array(doc, { minLength: 1, maxLength: 12 }).map((list) => list.map((d, i): SearchDoc => ({ id: `d${i}`, ...d })));

    it("is deterministic and sorted best first with scores above zero", () => {
      fc.assert(
        fc.property(corpus, word, (list, q) => {
          const a = new Bm25Index(list).search(q, 20);
          expect(new Bm25Index(list).search(q, 20)).toEqual(a);
          for (let i = 1; i < a.length; i += 1) expect(a[i - 1]!.score).toBeGreaterThanOrEqual(a[i]!.score);
          expect(a.every((h) => h.score > 0)).toBe(true);
        }),
      );
    });
    it("keeps the order documents were added in when scores tie", () => {
      fc.assert(
        fc.property(word, fc.integer({ min: 2, max: 8 }), (w, n) => {
          const same = Array.from({ length: n }, (_, i): SearchDoc => ({ id: `d${i}`, text: `${w} filler words here` }));
          expect(new Bm25Index(same).search(w, n).map((h) => h.doc.id)).toEqual(same.map((d) => d.id));
        }),
      );
    });
    it("gives a document the same score whatever order the documents are listed in", () => {
      fc.assert(
        fc.property(corpus, word, (list, q) => {
          const forward = new Bm25Index(list).search(q, 50);
          const backward = new Map(new Bm25Index([...list].reverse()).search(q, 50).map((h) => [h.doc.id, h.score]));
          for (const h of forward) expect(backward.get(h.doc.id)).toBeCloseTo(h.score, 9);
        }),
      );
    });
    it("a limit only cuts the list, it never reorders it", () => {
      fc.assert(
        fc.property(corpus, word, fc.integer({ min: 1, max: 5 }), (list, q, limit) => {
          const idx = new Bm25Index(list);
          expect(idx.search(q, limit).map((h) => h.doc.id)).toEqual(idx.search(q, 50).slice(0, limit).map((h) => h.doc.id));
        }),
      );
    });
    it("adding a document about something else does not change the best hit", () => {
      fc.assert(
        fc.property(corpus, fc.nat(), (list, pick) => {
          const words = list[0]!.text.split(" ");
          const q = words[pick % words.length]!;
          const first = new Bm25Index(list).search(q, 1)[0]!;
          const extra: SearchDoc = { id: "extra", text: "1234 5678" };
          expect(new Bm25Index([...list, extra]).search(q, 1)[0]!.doc.id).toBe(first.doc.id);
        }),
      );
    });
  });
});
