import { createKernel, wrongChecks } from "@learning-os/kernel";
import { PackSchema, type Question } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { createFakeAdapter, testEnv } from "../../../../packages/kernel/src/testing";
import sample from "@/packs/samples/sample-math-8.json";
import { codeCheckLines } from "@/components/ai/labels";
import { gradeTask, hintHasWrongSum, hintTask } from "./grading";
import { packPassages, passagesForQuestion } from "./passages";

const pack = PackSchema.parse(sample);
const numeric = pack.questions.find((q) => q.type === "numeric") as Question;
const written = pack.questions.find((q) => q.id === "q-one-explain") as Question;

describe("packPassages", () => {
  it("gives every concept a summary passage and one per paragraph, with stable ids", () => {
    const all = packPassages(pack);
    expect(all.length).toBeGreaterThan(pack.concepts.length);
    for (const concept of pack.concepts) expect(all.find((p) => p.id === `${concept.id}#0`)?.text).toBe(concept.summary);
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    expect(packPassages(pack)).toEqual(all);
  });
  it("limits to a question's own concepts", () => {
    const own = passagesForQuestion(pack, numeric);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((p) => numeric.conceptIds.some((id) => p.id.startsWith(`${id}#`)))).toBe(true);
  });
});

describe("hint and grade ask for the code steps", () => {
  it("a hint checks the attempt, looks the question up in its concepts, and checks the hint written", () => {
    const task = hintTask({ question: numeric, attempt: "3 × 4 = 13", earlierHints: [], language: "en", passages: passagesForQuestion(pack, numeric) });
    expect(task.codeChecks).toMatchObject({ learnerText: "3 × 4 = 13", lookup: { query: numeric.stem } });
    expect(task.codeChecks?.lookup?.passages.length).toBeGreaterThan(0);
  });
  it("a grade checks the answer and sends no lookup when there are no passages", () => {
    const task = gradeTask(written, "2 + 2 = 5", { language: "en" });
    expect(task.codeChecks).toEqual({ learnerText: "2 + 2 = 5" });
  });
});

describe("through the Kernel, on the device", () => {
  it("puts the right sum in front of the model and lets the screen see a wrong sum in the hint it wrote", async () => {
    const adapter = createFakeAdapter(() => "Check again: 3 × 4 = 13.", "device");
    const kernel = createKernel({ adapter, env: () => testEnv(), limits: { buckets: false, retry: false } });
    const result = await kernel.run(hintTask({ question: numeric, attempt: "I got 6 × 7 = 43", earlierHints: [], language: "en", passages: passagesForQuestion(pack, numeric) }));
    if (result.status !== "done") throw new Error("not done");
    expect(result.trace.target).toBe("device");
    expect(JSON.stringify(adapter.calls[0]!.parts)).toContain("6 × 7 is 42");
    // Only a wrong sum in the hint itself (stage "after") keeps it from being shown; a wrong sum in the learner's attempt does not.
    expect(hintHasWrongSum(result.codeChecks)).toBe(true);
    expect(hintHasWrongSum(result.codeChecks?.filter((c) => c.stage === "before"))).toBe(false);
    expect(wrongChecks(result.codeChecks).map((c) => `${c.stage}:${c.text}`)).toEqual(["before:6 × 7 = 43", "after:3 × 4 = 13"]);
    expect(codeCheckLines(result.trace.codeChecks)).toEqual([
      "Sum in your answer: 6 × 7 = 43 is wrong (6 × 7 is 42)",
      'Found the passage "Variables and expressions" in your pack',
      "Sum in the answer written: 3 × 4 = 13 is wrong (3 × 4 is 12)",
    ]);
  });
});
