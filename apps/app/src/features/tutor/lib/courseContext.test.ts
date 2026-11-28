import { createKernel } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "@learning-os/kernel/testing";
import type { Course, Pack } from "@learning-os/schema";
import { beforeEach, describe, expect, it } from "vitest";
import { liveText, splitGeneral } from "@/agent/general";
import { db } from "@/data/db";
import { COURSE_CARD_CHARS, courseOutline, formatOutline, loadMaterial } from "./material";
import { canRunOther, otherRunText, runOtherLabel } from "./otherRun";
import { buildTurnTask } from "./turn";

const pack = (id: string, concepts: string[]): Pack =>
  ({
    schemaVersion: 1,
    id,
    title: id,
    subjectProfile: "general",
    level: "intro",
    language: "en",
    concepts: concepts.map((title, i) => ({ id: `${id}-c${i}`, title, summary: "s", prerequisites: [], explanations: { simple: "s", standard: "s", deep: "s" }, sourceRefs: [] })),
    questions: [],
    workedExamples: [],
    diagrams: [],
  }) as unknown as Pack;

const course = {
  id: "c-sts",
  title: "Software testing strategy",
  units: [
    { id: "u2", title: "Ports, Adapters, and Contract Checks", order: 1, topics: [{ id: "t1", title: "Fake adapters" }, { id: "t2", title: "Known topic", known: true }], status: "outline" },
    { id: "u1", title: "Testing Strategy Goal and Priorities", order: 0, topics: [], packId: "sts-1", status: "ready" },
  ],
  exams: [],
} as unknown as Course;

beforeEach(async () => {
  await Promise.all([db.courses.clear(), db.packs.clear()]);
});

const kernelWith = (reply: string, routePref?: "device" | "cloud") => {
  const adapter = createFakeAdapter(() => reply);
  return { adapter, kernel: createKernel({ adapter, env: () => testEnv({ device: "unavailable", ...(routePref ? { routePref } : {}) }), limits: { buckets: false, retry: false } }) };
};

describe("the tutor knows its own course (MD-511)", () => {
  it("outlines the course: its units in order, each built unit's concepts, planned topics, and where the learner is", async () => {
    await db.courses.put({ id: "c-sts", title: "Software testing strategy", tone: "cloud", unitIndex: 1, unitCount: 2, unitTitle: "Testing Strategy Goal and Priorities", cardsDue: 0, weakConcepts: [], updatedAt: 1, course });
    await db.packs.put({ id: "sts-1", courseId: "c-sts", unitIndex: 1, title: "Testing Strategy Goal and Priorities", pack: pack("sts-1", ["Project Testing Pyramid", "Risk-based priorities"]), updatedAt: 1 });

    expect(await courseOutline("c-sts")).toBe(
      [
        "Course: Software testing strategy (2 units). The learner is on unit 1.",
        "Unit 1. Testing Strategy Goal and Priorities: Project Testing Pyramid; Risk-based priorities",
        "Unit 2. Ports, Adapters, and Contract Checks (not built yet; planned topics): Fake adapters",
      ].join("\n"),
    );
    expect(await courseOutline(null)).toBe("");
  });

  it("falls back to the packs for a course with no syllabus, and keeps the outline within its size", async () => {
    await db.courses.put({ id: "c-seed", title: "Seed", tone: "cloud", unitIndex: 0, unitCount: 1, unitTitle: "", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    await db.packs.put({ id: "p1", courseId: "c-seed", unitIndex: 1, title: "Only unit", pack: pack("p1", ["A"]), updatedAt: 1 });
    expect(await courseOutline("c-seed")).toBe("Course: Seed (1 unit).\nUnit 1. Only unit: A");
    const long = formatOutline("Long", [{ title: "U", built: true, concepts: Array.from({ length: 400 }, (_, i) => `Concept ${i}`) }], null, COURSE_CARD_CHARS);
    expect(long.length).toBe(COURSE_CARD_CHARS);
    expect(long.endsWith("…")).toBe(true);
  });

  it("reads the sources added to the course and its card, and keeps the card when the thread pins a source", async () => {
    await db.sources.clear();
    await db.passages.clear();
    await db.courses.put({ id: "c-sts", title: "Software testing strategy", tone: "cloud", unitIndex: 1, unitCount: 2, unitTitle: "", cardsDue: 0, weakConcepts: [], updatedAt: 1, course });
    await db.packs.put({ id: "sts-1", courseId: "c-sts", unitIndex: 1, title: "Testing Strategy Goal and Priorities", pack: pack("sts-1", ["Project Testing Pyramid"]), updatedAt: 1 });
    await db.sources.bulkPut([
      { id: "src-in", kind: "url", title: "Martin Fowler on test pyramids", courseId: "c-sts", status: "ready", createdAt: 1 },
      { id: "src-other", kind: "url", title: "Elsewhere", status: "ready", createdAt: 1 },
    ] as never);
    await db.passages.bulkPut([
      { id: "pin", sourceId: "src-in", ord: 0, text: "The pyramid keeps slow tests few.", tokens: 8 },
      { id: "pout", sourceId: "src-other", ord: 0, text: "Not this course.", tokens: 4 },
    ]);
    const m = await loadMaterial("c-sts");
    expect([...m.titles.values()]).toEqual(expect.arrayContaining(["Testing Strategy Goal and Priorities", "Martin Fowler on test pyramids", "Course outline"]));
    expect(m.passages.some((p) => p.id === "pout")).toBe(false);
    expect(m.card?.text).toContain("Unit 1. Testing Strategy Goal and Priorities: Project Testing Pyramid");
    expect(m.vocabulary).toEqual(expect.arrayContaining(["Project Testing Pyramid", "Fake adapters", "Ports, Adapters, and Contract Checks"]));
    const pinned = await loadMaterial("c-sts", ["src-in"]);
    expect(pinned.passages.map((p) => p.sourceId)).toEqual(["src-in", pinned.card!.sourceId]);
  });

  it("sends the outline with a tutor turn, so a question about the course is answered from it", async () => {
    const { kernel, adapter } = kernelWith("It is a course on testing strategy, in 2 units.");
    const outline = "Course: Software testing strategy (2 units).\n1. Testing Strategy Goal and Priorities: Project Testing Pyramid";
    const task = buildTurnTask({ mode: "explain", question: "so what this course is about?", courseTitle: "Software testing strategy", outline, sent: [], history: [], weak: [], web: false });
    const result = await kernel.run(task);
    expect(result.status).toBe("done");
    const sent = JSON.stringify(adapter.calls[0]!.parts);
    expect(sent).toContain("COURSE OUTLINE");
    expect(sent).toContain("Project Testing Pyramid");
    expect(adapter.calls[0]!.system).toContain("answered from the COURSE OUTLINE");
    // No sentence about general knowledge is asked for: a mark the screen turns into a tag.
    expect(adapter.calls[0]!.system).toContain("[GENERAL]");
    expect(adapter.calls[0]!.system).not.toContain("say that you are doing that");
  });
});

describe("Run on this device (MD-511)", () => {
  it("is not offered when the device has no model, and says where the answer really ran when the Kernel falls back", async () => {
    expect(canRunOther("cloud", "unsupported", true)).toBe(false);
    expect(canRunOther("cloud", "downloadable", true)).toBe(false);
    expect(canRunOther("cloud", "ready", true)).toBe(true);
    expect(canRunOther("device", "ready", false)).toBe(false);
    expect(runOtherLabel("cloud")).toBe("Run on this device");
    expect(runOtherLabel("device")).toBe("Run in the cloud");

    // Asked for the device, with no device model: the Kernel answers in the cloud, and the panel must say so.
    const { kernel } = kernelWith("Same answer.", "device");
    const task = buildTurnTask({ mode: "explain", question: "What is a fake adapter?", courseTitle: null, sent: [], history: [], weak: [], web: false });
    const result = await kernel.run(task);
    expect(result.status).toBe("done");
    const ran = result.status === "done" ? result.trace.target : undefined;
    expect(ran).toBe("cloud");
    expect(otherRunText("device", ran)).toEqual({ heading: "The same question, in the cloud", note: "This device had no model ready, so the cloud answered instead." });
    expect(otherRunText("device", "device")).toEqual({ heading: "The same question, on this device", note: null });
    expect(otherRunText("device")).toEqual({ heading: "The same question, on this device", note: null });
  });
});

describe("the general-knowledge tag (MD-511)", () => {
  it("takes the model's mark out of the answer and keeps the prose clean", async () => {
    const { kernel } = kernelWith("[GENERAL]\nMutation testing changes the code on purpose to check that the tests notice.");
    const task = buildTurnTask({ mode: "explain", question: "What is mutation testing?", courseTitle: null, sent: [], history: [], weak: [], web: false });
    const result = await kernel.run(task);
    const text = result.status === "done" ? result.text : "";
    expect(splitGeneral(text)).toEqual({ text: "Mutation testing changes the code on purpose to check that the tests notice.", general: true });
    expect(splitGeneral("From the lesson [P1].")).toEqual({ text: "From the lesson [P1].", general: false });
    // While it streams, the mark never shows, even half-arrived.
    expect(liveText("[GEN")).toBe("");
    expect(liveText("[GENERAL]\nMutation")).toBe("Mutation");
    expect(liveText("Plain")).toBe("Plain");
  });
});
