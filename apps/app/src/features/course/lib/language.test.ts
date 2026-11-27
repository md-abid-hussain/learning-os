import type { JobContext } from "@learning-os/jobs";
import type { BuildOutcome, PackBuilder } from "@learning-os/pack-builder";
import { CourseSchema, PackSchema, type Job } from "@learning-os/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import linear from "../../../../../../samples/packs/linear-equations-argon.pack.json";
import { db } from "@/data/db";

const runTask = vi.hoisted(() => vi.fn());
vi.mock("@/kernel/runtime", () => ({ getKernel: () => null, getModelRoutes: () => null, runTask }));

import { reasonSentence } from "@/features/route/model";
import { createUnitBuildHandler, writeBrief } from "./build";
import { SyllabusDraftSchema, syllabusTask, toCourse, toDraftCourses } from "./syllabus";
import { saveCourses } from "./store";

const hindi = "ऑपरेटिंग सिस्टम। सप्ताह 1 से 2: प्रक्रियाएँ और थ्रेड। शेड्यूलर वह हिस्सा है जो तय करता है कि कौन सी प्रक्रिया चलेगी।";
const english = "Operating Systems. Week 1 to 2: processes and threads. The scheduler is the part that decides which process runs next.";
const draft = SyllabusDraftSchema.parse({ courses: [{ title: "Operating Systems", units: [{ title: "Processes", topics: ["PCB"] }] }] });
const prefs = { where: "cloud" as const, auto: true, enrichWithWeb: false };

describe("a course's language (course content in other languages)", () => {
  it("is found from the pasted text, and stored on the course only when it is not English", () => {
    const [hi] = toDraftCourses(draft, { text: hindi, today: "2026-11-26" });
    const [en] = toDraftCourses(draft, { text: english, today: "2026-11-26" });
    expect(hi!.language).toBe("hi");
    expect(en!.language).toBe("en");
    expect(toCourse(hi!, 1, prefs).language).toBe("hi");
    expect(toCourse(en!, 1, prefs).language).toBeUndefined();
    // The learner can change it on the review screen.
    expect(toCourse({ ...en!, language: "de" }, 1, prefs).language).toBe("de");
    expect(toCourse({ ...hi!, language: "pt-BR" }, 1, prefs).language).toBe("pt");
  });

  it("is a lowercase base code in the course schema, and optional so older courses still parse", () => {
    const base = toCourse(toDraftCourses(draft)[0]!, 1, prefs);
    expect(CourseSchema.safeParse({ ...base, language: "hi" }).success).toBe(true);
    expect(CourseSchema.safeParse({ ...base, language: "Hindi" }).success).toBe(false);
    expect(CourseSchema.safeParse(base).success).toBe(true);
  });

  it("reads a syllabus in another language in the cloud: the task carries the non-english need", () => {
    expect(syllabusTask(hindi, "2026-11-26").needs).toEqual(["non-english"]);
    expect(syllabusTask(english, "2026-11-26").needs).toBeUndefined();
  });

  describe("the build", () => {
    const pack = PackSchema.parse(linear);
    const ctx = (params: Record<string, unknown>): JobContext =>
      ({ job: { id: "j1", kind: "unit.build", params, state: "running" } as unknown as Job, signal: new AbortController().signal, report: () => {}, checkpoint: async () => {}, enqueueChild: async () => {} }) as never;
    const outcome = { status: "complete", built: { pack, checksum: "c" }, state: { sections: {}, flags: [] } } as unknown as BuildOutcome;

    beforeEach(async () => {
      await Promise.all([db.courses.clear(), db.packs.clear(), db.kv.clear(), db.builds.clear()]);
      runTask.mockReset();
    });

    it("builds the unit in the course's language, and English when the course has none", async () => {
      for (const [id, language, expected] of [["c-hi", "hi", "hi"], ["c-en", undefined, "en"]] as const) {
        const [d] = toDraftCourses(draft, { text: english, today: "2026-11-26" });
        const course = toCourse({ ...d!, id, language: language ?? "en" }, 1, prefs);
        await saveCourses([course]);
        let seen: unknown;
        const builder = { load: async () => null, resume: async () => outcome, start: async (input: { options: { language: string } }) => ((seen = input.options.language), outcome), store: {} as never } as unknown as PackBuilder;
        const handler = createUnitBuildHandler({ brief: async () => "b".repeat(500), createBuilder: () => builder });
        await handler(ctx({ courseId: id, unitId: "u-processes" }));
        expect(seen).toBe(expected);
      }
    });

    it("asks for the study brief in the course's language", async () => {
      runTask.mockResolvedValue({ status: "done", text: "x".repeat(500) });
      const [d] = toDraftCourses(draft, { text: hindi, today: "2026-11-26" });
      const course = toCourse(d!, 1, prefs);
      await writeBrief(course, course.units[0]!, false);
      expect(JSON.stringify(runTask.mock.calls[0]![0].parts)).toContain("Write the whole brief in Hindi.");
      const [e] = toDraftCourses(draft, { text: english, today: "2026-11-26" });
      const en = toCourse(e!, 1, prefs);
      await writeBrief(en, en.units[0]!, false);
      expect(JSON.stringify(runTask.mock.calls[1]![0].parts)).not.toContain("Write the whole brief in");
    });
  });
});

describe("the reason line for a non-English task", () => {
  it("says the spec's sentence when the language was the only need, and keeps the full list otherwise", () => {
    expect(reasonSentence({ target: "cloud", reason: "needs-cloud-capability", needs: ["non-english"] })).toBe("On-device answers are in English, so the cloud answered this one.");
    expect(reasonSentence({ target: "cloud", reason: "needs-cloud-capability", needs: ["non-english", "long-output"] })).toContain("write a long answer");
  });
});

describe("ids for courses whose titles have no Latin letters", () => {
  const two = SyllabusDraftSchema.parse({
    courses: [
      { title: "परिपथ विश्लेषण", units: [{ title: "मूल नियम" }, { title: "किरचॉफ के नियम" }] },
      { title: "تحليل الدوائر الكهربائية", units: [{ title: "القوانين الأساسية" }] },
    ],
  });

  it("gives each its own stable id, so one never overwrites another (they were all c-x)", () => {
    const [hi, ar] = toDraftCourses(two);
    expect(hi!.id).not.toBe(ar!.id);
    expect(hi!.id).not.toBe("c-x");
    expect(hi!.units.map((u) => u.id)).toHaveLength(new Set(hi!.units.map((u) => u.id)).size);
    expect(toDraftCourses(two)[0]!.id).toBe(hi!.id);
    for (const id of [hi!.id, ar!.id, ...hi!.units.map((u) => u.id)]) expect(id).toMatch(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
  });

  it("folds accents in Latin titles instead of dropping the letter", () => {
    const [c] = toDraftCourses(SyllabusDraftSchema.parse({ courses: [{ title: "Netzwerksätze", units: [{ title: "Überlagerung" }] }] }));
    expect(c!.id).toBe("c-netzwerksatze");
    expect(c!.units[0]!.id).toBe("u-uberlagerung");
  });
});
