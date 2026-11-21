import { describe, expect, it } from "vitest";
import {
  CHUNK_MAX_BYTES,
  PackSchema,
  StudyEventSchema,
  compareEvents,
  ROLES,
  assembleChunks,
  chunkItems,
  chunkPack,
  hasAtLeast,
  mergeEvents,
  personalWorkspaceId,
  type Pack,
  type StudyEvent,
} from "./index";

const basePack = (): Pack =>
  PackSchema.parse({
    schemaVersion: 1,
    id: "algebra-1",
    title: "Linear equations",
    subjectProfile: "school",
    level: "Class 8",
    language: "en",
    concepts: [
      {
        id: "balance",
        title: "Keeping an equation balanced",
        summary: "Do the same thing to both sides.",
        explanations: { simple: "s", standard: "m", deep: "d" },
      },
      {
        id: "isolate",
        title: "Isolating the variable",
        summary: "Undo operations in reverse order.",
        prerequisites: ["balance"],
        explanations: { simple: "s", standard: "m", deep: "d" },
      },
    ],
    questions: [
      {
        id: "q1",
        conceptIds: ["isolate"],
        type: "mcq",
        stem: "Solve 2x + 6 = 14",
        options: ["3", "4", "5"],
        answer: "4",
        hintLadder: ["Subtract 6 from both sides."],
      },
      {
        id: "q2",
        conceptIds: ["balance"],
        type: "short",
        stem: "Why must both sides change together?",
        answer: "To keep the two sides equal.",
        rubric: { criteria: [{ id: "equal", description: "Mentions equality is preserved", marks: 2 }] },
      },
    ],
  });

describe("roles", () => {
  it("has exactly four roles", () => {
    expect(ROLES).toEqual(["owner", "admin", "teacher", "learner"]);
  });
  it("orders privileges", () => {
    expect(hasAtLeast("owner", "admin")).toBe(true);
    expect(hasAtLeast("teacher", "teacher")).toBe(true);
    expect(hasAtLeast("learner", "teacher")).toBe(false);
  });
  it("derives a stable personal workspace id", () => {
    expect(personalWorkspaceId("abc")).toBe("p_abc");
  });
});

describe("PackSchema", () => {
  it("accepts a valid pack and applies defaults", () => {
    const pack = basePack();
    expect(pack.diagrams).toEqual([]);
    expect(pack.concepts[0]?.prerequisites).toEqual([]);
  });

  it("rejects an mcq whose answer is not an option", () => {
    const raw = structuredClone(basePack());
    raw.questions[0]!.answer = "9";
    expect(PackSchema.safeParse(raw).success).toBe(false);
  });

  it("rejects a written question without a rubric", () => {
    const raw = structuredClone(basePack());
    delete raw.questions[1]!.rubric;
    expect(PackSchema.safeParse(raw).success).toBe(false);
  });

  it("rejects references to unknown concepts", () => {
    const raw = structuredClone(basePack());
    raw.questions[0]!.conceptIds = ["missing"];
    expect(PackSchema.safeParse(raw).success).toBe(false);
  });

  it("rejects duplicate ids", () => {
    const raw = structuredClone(basePack());
    raw.concepts[1]!.id = "balance";
    expect(PackSchema.safeParse(raw).success).toBe(false);
  });

  it("allows at most three hints", () => {
    const raw = structuredClone(basePack());
    raw.questions[0]!.hintLadder = ["a", "b", "c", "d"];
    expect(PackSchema.safeParse(raw).success).toBe(false);
  });
});

describe("chunking", () => {
  it("keeps every chunk within the limit and round-trips", () => {
    const items = Array.from({ length: 50 }, (_, i) => ({ id: `i${i}`, text: "x".repeat(1000) }));
    const chunks = chunkItems(items, 8 * 1024);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.bytes).toBeLessThanOrEqual(8 * 1024);
    expect(chunks.flatMap((c) => c.items)).toEqual(items);
  });

  it("fails loudly when one item cannot fit", () => {
    expect(() => chunkItems([{ text: "x".repeat(5000) }], 1024)).toThrow(/exceeds the chunk limit/);
  });

  it("uses a 900 KB default below Firestore's 1 MiB document limit", () => {
    expect(CHUNK_MAX_BYTES).toBe(900 * 1024);
    expect(CHUNK_MAX_BYTES).toBeLessThan(1024 * 1024);
  });

  it("chunks and reassembles a pack", () => {
    const pack = basePack();
    const sections = assembleChunks(chunkPack(pack));
    expect(sections.concepts).toEqual(pack.concepts);
    expect(sections.questions).toEqual(pack.questions);
  });
});

describe("events", () => {
  const ev = (id: string, ts: number, deviceId: string): StudyEvent => ({
    v: 1,
    id,
    ts,
    deviceId,
    packId: "algebra-1",
    conceptId: "balance",
    type: "answered",
    outcome: "correct",
  });

  it("merges two devices into the same order whichever arrives first", () => {
    const laptop = [ev("a", 10, "laptop"), ev("c", 30, "laptop")];
    const tablet = [ev("b", 20, "tablet"), ev("d", 30, "tablet")];
    const one = mergeEvents(laptop, tablet).map((e) => e.id);
    const two = mergeEvents(tablet, laptop).map((e) => e.id);
    expect(one).toEqual(["a", "b", "c", "d"]);
    expect(two).toEqual(one);
  });

  it("drops duplicates by id", () => {
    expect(mergeEvents([ev("a", 10, "laptop")], [ev("a", 10, "laptop")])).toHaveLength(1);
  });

  it("breaks ties by code unit, not by locale: uppercase sorts before lowercase, underscore before letters", () => {
    const events = [ev("a", 5, "dev"), ev("B", 5, "dev"), ev("_x", 5, "dev"), ev("c", 5, "Dev2")];
    // localeCompare would put "a" before "B"; code units put "B" (66) before "_" (95) before "a" (97)
    expect(mergeEvents(events).map((e) => `${e.deviceId}:${e.id}`)).toEqual([
      "Dev2:c",
      "dev:B",
      "dev:_x",
      "dev:a",
    ]);
    expect(compareEvents(ev("a", 1, "x"), ev("a", 1, "x"))).toBe(0);
  });

  it("accepts a flashcard rating of 1 to 4 and rejects anything else", () => {
    const base = { ...ev("r", 1, "d"), type: "card_reviewed" as const };
    for (const rating of [1, 2, 3, 4]) expect(StudyEventSchema.safeParse({ ...base, rating }).success).toBe(true);
    for (const rating of [0, 5, 2.5, "3"]) expect(StudyEventSchema.safeParse({ ...base, rating }).success).toBe(false);
    expect(StudyEventSchema.safeParse(base).success).toBe(true);
  });

  it("accepts where the AI work ran (device or cloud), rejects anything else, and still accepts older events without it", () => {
    const base = ev("r", 1, "d");
    for (const ranOn of ["device", "cloud"]) expect(StudyEventSchema.safeParse({ ...base, ranOn }).success).toBe(true);
    for (const ranOn of ["rules", "", 1, null]) expect(StudyEventSchema.safeParse({ ...base, ranOn }).success).toBe(false);
    expect(StudyEventSchema.safeParse(base).success).toBe(true);
  });
});
