import { createKernel, type GenerateRequest } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "@learning-os/kernel/testing";
import { describe, expect, it } from "vitest";
import { checkAnswer, checkInCode, exerciseTask, setExercise, stepLines, type Exercise } from "./exercise";

const concept = {
  id: "pendulum-period",
  title: "Period of a pendulum",
  summary: "The period depends on length and gravity.",
  prerequisites: [],
  sourceRefs: [],
  keyPoints: ["T = 2π√(L/g)"],
  explanations: { simple: "s", standard: "A pendulum's period is T = 2π√(L/g).", deep: "d" },
};

const exercise: Exercise = {
  kind: "sim",
  title: "Time a pendulum",
  instructions: "1. Set the length to 2 m.\n2. Read the period.",
  question: "What is the period, in seconds?",
  expected: "about 2.84 s",
  number: 2.84,
  hint: "Use T = 2π√(L/g).",
  explanation: "T = 2π√(2/9.8) ≈ 2.84 s.",
  blockBrief: "A pendulum simulation, length 2, angle 10, gravity 9.8.",
};
const block = { v: 1, blocks: [{ type: "sim", sim: "pendulum", params: { length: 2, angle: 10, gravity: 9.8 } }] };

function kernelReplying(reply: (req: GenerateRequest, n: number) => string | Error) {
  const calls: GenerateRequest[] = [];
  const adapter = createFakeAdapter((req: GenerateRequest) => {
    calls.push(req);
    const out = reply(req, calls.length - 1);
    if (out instanceof Error) return out;
    return { text: out, source: req.mode === "ONLY_IN_CLOUD" ? ("cloud" as const) : ("device" as const) };
  });
  return { kernel: createKernel({ adapter, env: () => testEnv({}), limits: { buckets: false, retry: false } }), calls };
}

describe("setting an exercise", () => {
  it("asks for an exercise with the concept as data, on the cloud when asked", () => {
    const task = exerciseTask({ unitTitle: "Oscillations", concept, cloud: true });
    expect(task.needs).toEqual(["learner-chose-cloud"]);
    expect(task.schema).toBeTruthy();
    expect((task.parts[0] as { text: string }).text).toContain("Period of a pendulum");
    expect(exerciseTask({ unitTitle: "U", concept, cloud: false }).needs).toBeUndefined();
  });

  it("returns the exercise and its block, in two structured runs", async () => {
    const { kernel, calls } = kernelReplying((_r, n) => (n === 0 ? JSON.stringify(exercise) : JSON.stringify(block)));
    const out = await setExercise(kernel, { unitTitle: "Oscillations", concept, cloud: true });
    expect(out.status).toBe("ready");
    if (out.status === "ready") {
      expect(out.exercise.kind).toBe("sim");
      expect(out.block.blocks[0]).toMatchObject({ type: "sim", sim: "pendulum" });
    }
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.mode === "ONLY_IN_CLOUD")).toBe(true);
  });

  it("says plainly when the model fails, and never throws", async () => {
    const { kernel } = kernelReplying(() => new Error("500"));
    expect(await setExercise(kernel, { unitTitle: "U", concept, cloud: true })).toMatchObject({ status: "failed" });
  });
});

describe("checking an answer", () => {
  it("checks one number in code, with a little rounding allowed", () => {
    expect(checkInCode(exercise, "2.84")).toMatchObject({ correct: true });
    expect(checkInCode(exercise, "2.83 s")).toMatchObject({ correct: true });
    expect(checkInCode(exercise, "3.5")).toMatchObject({ correct: false });
    expect(checkInCode(exercise, "about three")).toBeNull();
    expect(checkInCode({ ...exercise, number: null }, "2.84")).toBeNull();
  });

  it("asks the model when the answer is not one number, with the answer as data", async () => {
    const { kernel, calls } = kernelReplying(() => JSON.stringify({ correct: true, feedback: "Yes, it gets longer." }));
    const out = await checkAnswer(kernel, { ...exercise, number: null, expected: "it increases" }, "the period goes up");
    expect(out).toMatchObject({ status: "checked", correct: true, how: "model" });
    expect((calls[0]!.parts[0] as { text: string }).text).toContain("<<<STUDENT ANSWER>>>");
  });

  it("does not call a model for a numeric answer", async () => {
    const { kernel, calls } = kernelReplying(() => "{}");
    expect(await checkAnswer(kernel, exercise, "2.84")).toMatchObject({ status: "checked", correct: true, how: "code" });
    expect(calls).toHaveLength(0);
  });
});

describe("stepLines", () => {
  it("puts numbered steps run together back on their own lines, and leaves good text alone", () => {
    expect(stepLines("1. Run it. 2. Change a to 14. 3. Read the output.")).toBe("1. Run it.\n2. Change a to 14.\n3. Read the output.");
    expect(stepLines("1. Run it.\n2. Read it.")).toBe("1. Run it.\n2. Read it.");
    expect(stepLines("Set length to 2.5 m and read the period.")).toBe("Set length to 2.5 m and read the period.");
  });
});
