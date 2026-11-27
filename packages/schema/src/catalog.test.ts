import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  CATALOG_LIMITS,
  CatalogBlockSchema,
  CatalogEntryDocSchema,
  CatalogIndexDocSchema,
  CatalogQuotaDocSchema,
  CatalogReportDocSchema,
  catalogDocKey,
  catalogKey,
  catalogQuotaDay,
  catalogSlug,
} from "./docs";
import { UnitTopicSchema, topicsToBuild } from "./course";

const ts = { toMillis: () => 1 };
const concept = (over: Record<string, unknown> = {}) => ({ id: "c1", title: "Black box testing", summary: "Testing without the code.", explanations: { simple: "a", standard: "b", deep: "c" }, ...over });
const block = (over: Record<string, unknown> = {}) => ({ concept: concept(), questions: [{ id: "q1", conceptIds: ["c1"], type: "mcq", stem: "Which?", options: ["A", "B"], answer: "A" }], ...over });

describe("catalogSlug", () => {
  it("ignores case, accents, punctuation and spacing", () => {
    expect(catalogSlug("Black-box Testing")).toBe("black-box-testing");
    expect(catalogSlug("  black box   testing ")).toBe("black-box-testing");
    expect(catalogSlug("BLACK_BOX: testing!")).toBe("black-box-testing");
    expect(catalogSlug("Netzwerksätze")).toBe("netzwerksatze");
    expect(catalogSlug("C & C++")).toBe("c-and-c-plus-plus");
  });

  it("never drops letters silently: mixed scripts and C++ / C# stay apart", () => {
    expect(catalogSlug("Class 10 गणित")).not.toBe(catalogSlug("Class 10 विज्ञान"));
    expect(catalogSlug("Class 10 गणित")).toMatch(/^class-10-h[a-z0-9]+$/);
    expect(catalogSlug("Chapter 1: बीजगणित")).not.toBe(catalogSlug("Chapter 1: ज्यामिति"));
    expect(new Set([catalogSlug("C++ basics"), catalogSlug("C# basics"), catalogSlug("C basics")]).size).toBe(3);
    expect(catalogSlug("C++ basics")).toBe("c-plus-plus-basics");
    expect(catalogSlug("Straße")).not.toBe(catalogSlug("Strae"));
  });

  it("gives a stable hash to a title with no Latin letters, and different titles differ", () => {
    const a = catalogSlug("परीक्षण");
    expect(a).toMatch(/^h[a-z0-9]+$/);
    expect(catalogSlug(" परीक्षण ")).toBe(a);
    expect(catalogSlug("सॉफ्टवेयर")).not.toBe(a);
  });

  it("is always a normalised slug within its limit, and idempotent (property)", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), fc.integer({ min: 8, max: 120 }), (s, max) => {
        const slug = catalogSlug(s, max);
        expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
        expect(slug.length).toBeLessThanOrEqual(max);
        if (!slug.startsWith("h") || /[a-z0-9]/i.test(s)) expect(catalogSlug(slug, max)).toBe(slug);
      }),
    );
  });
});

describe("catalogKey", () => {
  it("is subject, title, level and language; equal for differently written titles", () => {
    const k = catalogKey({ subject: "Software Testing", title: "Black-box testing", level: "beginner", language: "en" });
    expect(k).toBe("software-testing~black-box-testing~beginner~en");
    expect(catalogKey({ subject: "software testing", title: "black box  testing", level: "beginner", language: "en" })).toBe(k);
    expect(catalogKey({ subject: "Software Testing", title: "Black-box testing", level: "advanced", language: "en" })).not.toBe(k);
    expect(catalogKey({ subject: "Software Testing", title: "Black-box testing", level: "beginner", language: "hi" })).not.toBe(k);
  });

  it("matches the key the rules compute from a document's own fields (property)", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 200 }), fc.string({ minLength: 1, maxLength: 200 }), fc.constantFrom("beginner", "intermediate", "advanced" as const), (subject, title, level) => {
        const key = catalogKey({ subject, title, level, language: "en" });
        const doc = { subjectKey: catalogSlug(subject, CATALOG_LIMITS.subjectKey), titleKey: catalogSlug(title), level, language: "en" };
        expect(catalogDocKey(doc)).toBe(key);
        expect(key).toMatch(/^[a-z0-9~-]{1,400}$/);
      }),
    );
  });
});

describe("unit topics", () => {
  it("a course from before the picker still validates; a build takes included topics that are not known", () => {
    expect(UnitTopicSchema.safeParse({ id: "t1", title: "A" }).success).toBe(true);
    expect(UnitTopicSchema.safeParse({ id: "t1", title: "A", included: false, known: true, catalogKey: "s~a~beginner~en" }).success).toBe(true);
    expect(UnitTopicSchema.safeParse({ id: "t1", title: "A", catalogKey: "S/A" }).success).toBe(false);
    const topics = [{ id: "a", title: "A" }, { id: "b", title: "B", included: false }, { id: "c", title: "C", known: true }, { id: "d", title: "D", included: true }];
    expect(topicsToBuild(topics).map((t) => t.id)).toEqual(["a", "d"]);
  });
});

describe("catalogQuotaDay", () => {
  it("is the UTC day as yyyymmdd", () => {
    expect(catalogQuotaDay(new Date("2026-11-27T23:30:00+05:30"))).toBe(20261127);
    expect(catalogQuotaDay(new Date("2026-11-28T04:00:00+05:30"))).toBe(20261127);
    expect(catalogQuotaDay(new Date("2026-01-05T00:00:00Z"))).toBe(20260105);
  });
});

describe("CatalogBlockSchema", () => {
  it("accepts one concept with what belongs to it", () => {
    expect(CatalogBlockSchema.safeParse(block()).success).toBe(true);
  });

  it("refuses prerequisites, source references, and parts that belong to another concept", () => {
    expect(CatalogBlockSchema.safeParse(block({ concept: concept({ prerequisites: ["c0"] }) })).success).toBe(false);
    expect(CatalogBlockSchema.safeParse(block({ concept: concept({ sourceRefs: [{ sourceId: "my-notes" }] }) })).success).toBe(false);
    expect(CatalogBlockSchema.safeParse(block({ questions: [{ id: "q1", conceptIds: ["c2"], type: "numeric", stem: "?", answer: "1" }] })).success).toBe(false);
    expect(CatalogBlockSchema.safeParse(block({ diagrams: [{ id: "d1", conceptId: "c2", format: "mermaid", content: "graph TD; A-->B", alt: "x" }] })).success).toBe(false);
    expect(CatalogBlockSchema.safeParse(block({ workedExamples: [{ id: "w1", conceptIds: ["c2"], problem: "p", steps: ["s"] }] })).success).toBe(false);
  });

  it("refuses a broken concept and too many questions", () => {
    expect(CatalogBlockSchema.safeParse(block({ concept: concept({ explanations: { simple: "a" } }) })).success).toBe(false);
    const many = Array.from({ length: CATALOG_LIMITS.questions + 1 }, (_, i) => ({ id: `q${i}`, conceptIds: ["c1"], type: "numeric", stem: "?", answer: "1" }));
    expect(CatalogBlockSchema.safeParse(block({ questions: many })).success).toBe(false);
  });
});

describe("catalog documents", () => {
  const entry = (over: Record<string, unknown> = {}) => ({
    schemaVersion: 1,
    subject: "Software testing",
    subjectKey: "software-testing",
    title: "Black box testing",
    titleKey: "black-box-testing",
    level: "beginner",
    language: "en",
    origin: "outline",
    model: "gemini",
    body: JSON.stringify(block()),
    builtBy: "u1",
    createdAt: ts,
    ...over,
  });

  it("accepts a valid topic and refuses what the rules refuse", () => {
    expect(CatalogEntryDocSchema.safeParse(entry()).success).toBe(true);
    for (const over of [{ origin: "library" }, { level: "expert" }, { titleKey: "Black-Box" }, { body: "x".repeat(CATALOG_LIMITS.body + 1) }, { extra: 1 }, { schemaVersion: 2 }, { language: "EN" }]) {
      expect(CatalogEntryDocSchema.safeParse(entry(over)).success, JSON.stringify(Object.keys(over))).toBe(false);
    }
  });

  it("index, quota and report documents", () => {
    expect(CatalogIndexDocSchema.safeParse({ subject: "S", entries: { "s~t~beginner~en": "T" }, lastKey: "s~t~beginner~en", updatedAt: ts }).success).toBe(true);
    expect(CatalogQuotaDocSchema.safeParse({ day: 20261127, count: CATALOG_LIMITS.perDay, lastKey: "k", updatedAt: ts }).success).toBe(true);
    expect(CatalogQuotaDocSchema.safeParse({ day: 20261127, count: CATALOG_LIMITS.perDay + 1, lastKey: "k", updatedAt: ts }).success).toBe(false);
    expect(CatalogReportDocSchema.safeParse({ reason: "wrong", createdAt: ts }).success).toBe(true);
    expect(CatalogReportDocSchema.safeParse({ reason: "boring", createdAt: ts }).success).toBe(false);
  });
});
