import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  CATALOG_LIMITS,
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
    body: JSON.stringify({ title: "Black box testing", summary: "s", section: {} }),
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
