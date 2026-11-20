import type { Flag } from "@learning-os/pack-builder";
import { PackSchema, type Pack } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { answerKeyCheckId, computeChecks, conceptStatus, diagramCheckId, questionForKey } from "./checks";

const pack = (): Pack => PackSchema.parse(structuredClone(sample));
const none = new Set<string>();

const mismatch = (p: Pack, conceptIndex = 0): { flag: Flag; questionId: string } => {
  const concept = p.concepts[conceptIndex]!;
  const question = p.questions.find((q) => q.conceptIds[0] === concept.id)!;
  return { questionId: question.id, flag: { code: "answer-key-mismatch", severity: "error", step: "verify", targetId: `${concept.id}:0`, message: "x", detail: { expected: question.answer, computed: "99" } } };
};

describe("computeChecks", () => {
  it("finds nothing to fix in a clean pack", () => {
    expect(computeChecks(pack(), [], none)).toEqual([]);
  });

  it("turns a build's answer-key mismatch into a check on that question, until it is resolved", () => {
    const p = pack();
    const { flag, questionId } = mismatch(p);
    const [check] = computeChecks(p, [flag], none);
    expect(check).toMatchObject({ id: answerKeyCheckId(questionId), to: { type: "question", id: questionId }, resolvable: true });
    expect(check!.detail).toContain("99");
    expect(computeChecks(p, [flag], new Set([answerKeyCheckId(questionId)]))).toEqual([]);
  });

  it("ignores a flag it cannot place instead of blocking on nothing", () => {
    const p = pack();
    expect(computeChecks(p, [{ code: "answer-key-mismatch", severity: "error", step: "verify", targetId: "nope:3", message: "x" }], none)).toEqual([]);
    expect(questionForKey(p, "nocolon")).toBeNull();
    expect(questionForKey(p, `${p.concepts[0]!.id}:-1`)).toBeNull();
  });

  it("blocks on a hint that gives the answer away, and clears the moment the hint is fixed", () => {
    const p = pack();
    const q = p.questions.find((x) => x.type === "mcq")!;
    const leaking = { ...p, questions: p.questions.map((x) => (x.id === q.id ? { ...x, hintLadder: [`The answer is ${x.answer}`] } : x)) };
    const checks = computeChecks(leaking, [], none);
    expect(checks.map((c) => c.id)).toEqual([`hint:${q.id}:0`]);
    expect(checks[0]!.resolvable).toBe(false);
    const fixed = { ...p, questions: p.questions.map((x) => (x.id === q.id ? { ...x, hintLadder: ["Think about the first step."] } : x)) };
    expect(computeChecks(fixed, [], none)).toEqual([]);
  });

  it("asks for a description when a diagram has none, and for a missing diagram only when the build failed to draw it", () => {
    const p = pack();
    const concept = p.concepts[0]!;
    const withDiagram: Pack = { ...p, diagrams: [{ id: "d1", conceptId: concept.id, format: "svg", content: "<svg/>", alt: "  " }] };
    expect(computeChecks(withDiagram, [], none).map((c) => c.id)).toEqual(["alt:d1"]);
    const bare = p.concepts.find((c) => !p.diagrams.some((d) => d.conceptId === c.id))!.id;
    const failed: Flag = { code: "diagram-failed", severity: "info", step: "diagrams", targetId: bare, message: "x" };
    expect(computeChecks(p, [failed], none).map((c) => c.id)).toEqual([diagramCheckId(bare)]);
    expect(computeChecks(p, [failed], new Set([diagramCheckId(bare)]))).toEqual([]);
  });
});

describe("conceptStatus", () => {
  it("needs review while a check is open, else edited, else fine", () => {
    const p = pack();
    const { flag } = mismatch(p);
    const checks = computeChecks(p, [flag], none);
    const id = p.concepts[0]!.id;
    expect(conceptStatus(id, checks, new Set([id]))).toBe("review");
    expect(conceptStatus(id, [], new Set([id]))).toBe("edited");
    expect(conceptStatus(id, [], none)).toBe("ok");
  });
});
