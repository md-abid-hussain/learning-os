import { PackSchema } from "@learning-os/schema";
import { emptyState, type PackState } from "@learning-os/learner-model";
import { loadStudyState, recordStudyEvent } from "@/features/study/lib/learner";
import { memoryStudyDeps } from "@/features/study/lib/testing";
import { describe, expect, it } from "vitest";
import linear from "../../../../../../samples/packs/linear-equations-argon.pack.json";
import { candidateConcepts, isAnswerTurn, MAX_CONCEPTS, MAX_VERDICTS, questionFor, resolveVerdicts, verdictEvent, verdictTask, VerdictSchema } from "./verdict";

const pack = PackSchema.parse(linear);
const concepts = candidateConcepts([pack], pack.concepts.map((c) => c.title).join(" "));

describe("tutor verdicts", () => {
  it("offers a numbered, capped list with the concepts the exchange mentions first", () => {
    const first = pack.concepts.find((c) => c.title.toLowerCase().includes("variable"));
    const list = candidateConcepts([pack], first?.title ?? "variable");
    expect(list.length).toBeLessThanOrEqual(MAX_CONCEPTS);
    expect(list.map((c) => c.n)).toEqual(list.map((_, i) => i + 1));
    if (first) expect(list[0]!.conceptId).toBe(first.id);
  });

  it("sends the learner's words and the concept list as data, through the grade kind with a plain schema", () => {
    const task = verdictTask({ asked: "What is x?", answer: "x = 4", reply: "Right.", concepts });
    expect(task.kind).toBe("grade");
    const text = JSON.stringify(task.parts);
    expect(text).toContain("x = 4");
    expect(text).toContain("<<<DATA");
    for (const heavy of ["maxItems", "maxLength", "pattern"]) expect(JSON.stringify(task.schema)).not.toContain(`"${heavy}"`);
  });

  it("drops numbers that are not in the list, repeats, and anything past the cap", () => {
    const raw = VerdictSchema.parse({ verdicts: [{ concept: 1, correct: true, confidence: 0.9, answer: "a" }, { concept: 1, correct: false, confidence: 0.9, answer: "b" }, { concept: 999, correct: true, confidence: 0.9, answer: "c" }] });
    const out = resolveVerdicts(raw, concepts);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ conceptId: concepts[0]!.conceptId, correct: true });
    expect(VerdictSchema.safeParse({ verdicts: Array.from({ length: MAX_VERDICTS + 1 }, (_, i) => ({ concept: i + 1, correct: true, confidence: 0.9, answer: "" })) }).success).toBe(false);
  });

  it("drops a verdict the model is not sure of", () => {
    const raw = VerdictSchema.parse({ verdicts: [{ concept: 1, correct: false, confidence: 0.3, answer: "x" }, { concept: 2, correct: true, confidence: 0.6, answer: "y" }] });
    expect(resolveVerdicts(raw, concepts).map((v) => v.conceptId)).toEqual([concepts[1]!.conceptId]);
  });

  it("writes a right answer without a question and a wrong one against a pack question of that concept", () => {
    const ref = concepts[0]!;
    const state = emptyState("k");
    const right = verdictEvent({ pack, conceptId: ref.conceptId, title: ref.title, correct: true, answer: "" }, state, "k")!;
    expect(right).toMatchObject({ type: "answered", outcome: "correct", packId: "k" });
    expect(right.questionId).toBeUndefined();
    const wrong = verdictEvent({ pack, conceptId: ref.conceptId, title: ref.title, correct: false, answer: "" }, state, "k", "device")!;
    expect(wrong).toMatchObject({ outcome: "incorrect", ranOn: "device" });
    expect(pack.questions.find((q) => q.id === wrong.questionId)?.conceptIds).toContain(ref.conceptId);
  });

  it("makes a wrong answer a card, through the same fold Practice uses", async () => {
    const ref = concepts[0]!;
    const state = emptyState("k");
    const input = verdictEvent({ pack, conceptId: ref.conceptId, title: ref.title, correct: false, answer: "" }, state, "k")!;
    const next = await foldOne(state, input);
    expect(Object.keys(next.cards)).toContain(input.questionId);
    expect(next.concepts[ref.conceptId]!.evidence.incorrect).toBe(1);
  });

  it("files the next miss under a question that has no card yet", () => {
    const ref = concepts[0]!;
    const own = pack.questions.filter((q) => q.conceptIds.includes(ref.conceptId));
    if (own.length < 2) return;
    const state = emptyState("k");
    const first = questionFor(pack, state, ref.conceptId)!;
    const withCard = { ...state, cards: { [first]: { questionId: first, conceptId: ref.conceptId } } } as unknown as PackState;
    expect(questionFor(pack, withCard, ref.conceptId)).not.toBe(first);
  });

  it("never treats a plain question as an answer, in either mode", () => {
    const asked = [{ role: "user" as const }, { role: "tutor" as const }];
    for (const q of ["Why do we subtract from both sides?", "how does this work", "Can you explain isolating a variable?", "What is a variable?"]) {
      expect(isAnswerTurn("check", [], q)).toBe(false);
      expect(isAnswerTurn("quiz", asked, q)).toBe(false);
    }
  });
  it("ignores acknowledgements and questions in other scripts", () => {
    const asked = [{ role: "user" as const }, { role: "tutor" as const }];
    for (const m of ["ok", "Thanks!", "next", "got it"]) expect(isAnswerTurn("quiz", asked, m)).toBe(false);
    expect(isAnswerTurn("check", [], "为什么要两边都减3？")).toBe(false);
    expect(isAnswerTurn("check", [], "لماذا نطرح 3؟")).toBe(false);
  });
  it("needs working in Check my work, and counts it when it has an equation or a number", () => {
    expect(isAnswerTurn("check", [], "3x + 5 = 20, so 3x = 15, so x = 5")).toBe(true);
    expect(isAnswerTurn("check", [], "I subtract then divide")).toBe(false);
    expect(isAnswerTurn("check", [], "I got 5")).toBe(false);
    expect(isAnswerTurn("check", [], "check problem 3")).toBe(false);
    expect(isAnswerTurn("check", [], "I don't get step 2")).toBe(false);
    expect(isAnswerTurn("check", [], "3x + 5 so 3x")).toBe(true);
    expect(isAnswerTurn("check", [], "2 * 4 gives 8")).toBe(true);
    expect(isAnswerTurn("check", [], "what is 2 + 3?")).toBe(false);
    expect(isAnswerTurn("check", [], "how do I solve 3x + 5?")).toBe(false);
    expect(isAnswerTurn("check", [], "3(x - 2) = 9, so x - 2 = 3")).toBe(true);
    expect(isAnswerTurn("check", [], "1/2 + 1/2 gives 1")).toBe(true);
    expect(isAnswerTurn("check", [], "Is x = 5 right?")).toBe(true);
  });
  it("counts working written in words in Check my work (MD-434)", () => {
    for (const m of ["five plus two is seven", "x equals six", "I did ten minus three then divided by two", "x squared plus two x", "two plus two is equal to four"]) expect(isAnswerTurn("check", [], m)).toBe(true);
    for (const m of ["I added them up", "one moment please", "a plus point is that I tried", "what is five plus two?", "Does x equal six?"]) expect(isAnswerTurn("check", [], m)).toBe(false);
    expect(isAnswerTurn("check", [], "Is it true that x equals six?")).toBe(true);
  });
  it("counts a Quiz me reply only after the tutor has asked, and not in other modes", () => {
    expect(isAnswerTurn("quiz", [], "To isolate the variable")).toBe(false);
    expect(isAnswerTurn("quiz", [{ role: "user" }, { role: "tutor" }], "To isolate the variable")).toBe(true);
    expect(isAnswerTurn("guide", [{ role: "tutor" }], "x = 5")).toBe(false);
  });
  it("asks a device miss to be surer than any other verdict before it becomes a card", () => {
    const raw = VerdictSchema.parse({ verdicts: [{ concept: 1, correct: false, confidence: 0.7, answer: "x" }] });
    expect(resolveVerdicts(raw, concepts, "device")).toHaveLength(0);
    expect(resolveVerdicts(raw, concepts, "cloud")).toHaveLength(1);
    expect(resolveVerdicts(VerdictSchema.parse({ verdicts: [{ concept: 1, correct: false, confidence: 0.9, answer: "x" }] }), concepts, "device")).toHaveLength(1);
  });
});

async function foldOne(state: PackState, input: NonNullable<ReturnType<typeof verdictEvent>>): Promise<PackState> {
  const deps = memoryStudyDeps();
  const { state: next } = await recordStudyEvent(input, state, { deps });
  expect((await loadStudyState("k", deps)).concepts).toBeDefined();
  return next;
}

describe("when nothing in the exchange names a concept", () => {
  it("offers none, so no call is made", () => {
    expect(candidateConcepts([pack], "hello there")).toEqual([]);
  });
});
