import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Passage } from "@learning-os/schema";
import { TUTOR_DEVICE_BUDGET } from "@learning-os/kernel";
import { labelPassages, readCitations } from "@/features/library/lib/ask";
import { ops } from "@/workers/ops";
import { cardPassage, COURSE_CARD_CHARS, formatOutline } from "./material";
import { expandQuery, fuseByRank, isMetaQuestion, retrieveForTurn, summaryPassages } from "./retrieve";
import { buildTurnTask, DEVICE_CHARS } from "./turn";

const passage = (id: string, text: string, sourceId = "s1", anchor?: string): Passage => ({ id, sourceId, ord: 0, text, tokens: Math.max(1, Math.ceil(text.length / 4)), ...(anchor ? { anchor } : {}) });
const sentOf = (passages: Passage[]) => labelPassages(passages, new Map(passages.map((p) => [p.sourceId, { id: p.sourceId, title: "Unit" }])));
const promptOf = (task: ReturnType<typeof buildTurnTask>) => `${task.system ?? ""}\n${task.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n")}`;

const text = (max: number) => fc.string({ minLength: 1, maxLength: max });
const history = fc.array(fc.record({ role: fc.constantFrom("user" as const, "tutor" as const), text: text(5000) }), { maxLength: 8 });
const mode = fc.constantFrom("explain" as const, "guide" as const, "quiz" as const, "check" as const);

describe("tutor prompts (MD-511), property tests", () => {
  it("always carry the course card, on the device and in the cloud", () => {
    fc.assert(
      fc.property(fc.array(text(3000), { maxLength: 6 }), text(COURSE_CARD_CHARS), history, mode, fc.boolean(), (bodies, card, hist, m, device) => {
        const task = buildTurnTask({ mode: m, question: "q", courseTitle: "C", outline: card, sent: sentOf(bodies.map((b, i) => passage(`p${i}`, b))), history: hist, weak: [], web: false, ...(device ? { sizing: "device" as const } : {}) });
        expect(promptOf(task)).toContain(`COURSE OUTLINE\n${card}`);
      }),
    );
  });

  it("never take a device prompt past the 6,000-token budget, however long the passages, history and summary are", () => {
    fc.assert(
      fc.property(
        fc.array(text(6000), { minLength: 0, maxLength: TUTOR_DEVICE_BUDGET.passagesMax }),
        text(COURSE_CARD_CHARS),
        history,
        fc.string({ maxLength: 6000 }),
        fc.string({ minLength: 1, maxLength: 2000 }),
        fc.array(text(200), { maxLength: 8 }),
        mode,
        (bodies, card, hist, summary, question, weak, m) => {
          const task = buildTurnTask({ mode: m, question, courseTitle: "A course", outline: card, sent: sentOf(bodies.map((b, i) => passage(`p${i}`, b))), history: hist, weak, web: false, summary, sizing: "device" });
          expect(Math.ceil(promptOf(task).length / 4)).toBeLessThanOrEqual(6000);
        },
      ),
    );
  });

  it("cut each passage of a device prompt to the size the planner counts for it", () => {
    const long = "a".repeat(3900);
    const device = promptOf(buildTurnTask({ mode: "explain", question: "q", courseTitle: null, sent: sentOf([passage("p", long)]), history: [], weak: [], web: false, sizing: "device" }));
    const cloud = promptOf(buildTurnTask({ mode: "explain", question: "q", courseTitle: null, sent: sentOf([passage("p", long)]), history: [], weak: [], web: false }));
    expect(Math.max(...[...device.matchAll(/a+/g)].map((m) => m[0].length))).toBe(DEVICE_CHARS.passage - 1);
    expect(cloud).toContain(long);
  });

  it("cite only labels that were sent", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 6 }), fc.array(fc.oneof(fc.integer({ min: 1, max: 12 }).map((n) => `[P${n}]`), text(40)), { maxLength: 30 }), (count, pieces) => {
        const sent = sentOf(Array.from({ length: count }, (_, i) => passage(`p${i}`, `Passage ${i} text.`, `s${i}`)));
        const labels = new Set(sent.map((s) => s.label));
        const ids = new Set(sent.map((s) => s.passage.id));
        const answer = readCitations(pieces.join(" "), sent);
        for (const c of answer.citations) expect(ids.has(c.passageId)).toBe(true);
        for (const m of answer.text.matchAll(/\[P(\d+)\]/g)) expect(labels.has(`P${m[1]}`)).toBe(true);
      }),
    );
  });
});

describe("retrieval pieces (MD-511)", () => {
  it("knows a question about the course from one about its content", () => {
    for (const q of ["so what this course is about?", "what is in unit 2?", "Give me an overview", "what will I learn", "what comes next?", "how many units are there?"]) expect(isMetaQuestion(q), q).toBe(true);
    for (const q of ["what is a variable?", "solve 3x + 5 = 20", "why did Lincoln speak at Gettysburg?"]) expect(isMetaQuestion(q), q).toBe(false);
  });

  it("expands a question with the course's own titles that share a word with it", () => {
    const vocabulary = ["Project Testing Pyramid", "Ports, Adapters, and Contract Checks", "Fake adapters"];
    expect(expandQuery("what are the layers of the pyramid?", vocabulary)).toBe("what are the layers of the pyramid? Project Testing Pyramid");
    expect(expandQuery("hello there", vocabulary)).toBeNull();
    expect(expandQuery("project testing pyramid", vocabulary)).toBeNull();
  });

  it("merges ranked lists by rank, best of both first", () => {
    const [a, b, c] = ["a", "b", "c"].map((id) => ({ passage: passage(id, id), score: 1 }));
    expect(fuseByRank([[a!, b!], [b!, c!]], 3).map((h) => h.passage.id)).toEqual(["b", "a", "c"]);
  });

  it("puts the card first for a question about the course, and falls back to summaries when nothing matched", async () => {
    const card = cardPassage("c1", "Course: C (2 units).");
    const passages = [passage("x0", "Summary of X", "u1", "X"), passage("x1", "More on X", "u1", "X"), passage("y0", "Summary of Y", "u2", "Y")];
    const material = { passages: [...passages, card], titles: new Map([["u1", "U1"], ["u2", "U2"], [card.sourceId, "Course outline"]]), card };
    const none = { index: async () => {}, remove: async () => {}, search: async () => [] };
    const some = { ...none, search: async () => [{ passage: passages[1]!, score: 1 }] };
    expect((await retrieveForTurn({ question: "what is this course about?", material, k: 6, retriever: some })).map((p) => p.id)).toEqual([card.id, "x1"]);
    expect((await retrieveForTurn({ question: "zzz", material, k: 6, retriever: none })).map((p) => p.id)).toEqual([card.id, "x0", "y0"]);
    expect(summaryPassages(passages, 1).map((p) => p.id)).toEqual(["x0"]);
  });

  it("indexes a passage's title, so a word only in the title still finds it", () => {
    ops.bm25Clear();
    ops.bm25Index({ passages: [passage("t1", "Each run checks the build against fixed outputs.", "s", "Snapshot testing"), passage("t2", "Unit tests run on every save.", "s", "Unit tests")] });
    expect(ops.bm25Search({ query: "snapshot", k: 3 }).map((h) => h.passage.id)).toEqual(["t1"]);
    ops.bm25Clear();
  });

  it("builds a card of at most about 400 tokens", () => {
    const card = formatOutline("Long", [{ title: "U", built: true, concepts: Array.from({ length: 400 }, (_, i) => `Concept ${i}`) }], null, COURSE_CARD_CHARS, "beginner");
    expect(card.length).toBeLessThanOrEqual(COURSE_CARD_CHARS);
    expect(card.startsWith("Course: Long (beginner, 1 unit).")).toBe(true);
  });
});
