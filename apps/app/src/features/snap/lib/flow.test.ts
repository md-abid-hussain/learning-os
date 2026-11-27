import { createKernel, type Env, type GenerateRequest, type GenerateResult, type ModelAdapter, type Trace } from "@learning-os/kernel";
import { testEnv } from "@learning-os/kernel/testing";
import { describe, expect, it } from "vitest";
import { MAX_HINTS, buildRead, buildSnapHint, buildSolve, buildVerify } from "./prompts";
import { answerOf, clean, isSingleNumber, withoutAssignment, normalizeUnit, parseRead, readPhoto, solve, unitsDisagree, writeHint } from "./flow";
import { stateFinalAnswer } from "./leak";

const QUESTION = "Solve for x: $3(x - 2) + 4 = 19$";
const PHOTO = { mimeType: "image/jpeg" as const, base64: "AAAA" };

type Reply = (req: GenerateRequest, call: number) => string | Partial<GenerateResult> | Error;

/** A fake model that says where it ran the way the SDK does: the device for the device modes, the cloud for the others. */
function fake(reply: Reply, devicePhotos = true) {
  const calls: GenerateRequest[] = [];
  const adapter: ModelAdapter = {
    async generate(req) {
      const call = calls.length;
      calls.push(req);
      const hasImage = req.parts.some((part) => part.type === "image");
      const onDevice = req.mode === "ONLY_ON_DEVICE" || req.mode === "PREFER_ON_DEVICE";
      if (req.mode === "ONLY_ON_DEVICE" && hasImage && !devicePhotos) throw new Error("The on-device model does not take images.");
      // PREFER_ON_DEVICE falls back to the cloud by itself when the device cannot take the photo.
      const source: GenerateResult["source"] = onDevice && !(hasImage && !devicePhotos) ? "device" : "cloud";
      const out = reply(req, call);
      if (out instanceof Error) throw out;
      return { source, ...(typeof out === "string" ? { text: out } : out) } as GenerateResult;
    },
  };
  return { adapter, calls };
}

const kernelFor = (adapter: ModelAdapter, env: Partial<Env> = {}, traces: Trace[] = []) =>
  createKernel({ adapter, env: () => testEnv(env), limits: { buckets: false, retry: false }, onTrace: (trace) => traces.push(trace) });

const text = (req: GenerateRequest) => req.parts.map((part) => (part.type === "text" ? part.text : "")).join("\n");

describe("the prompts", () => {
  it("keep the question out of the instructions and put it in a data block", () => {
    for (const built of [buildSnapHint({ question: QUESTION, earlier: [], rung: 1 }), buildSolve(QUESTION), buildVerify(QUESTION)]) {
      const [instructions, data] = built.parts as { text: string }[];
      expect(instructions!.text).not.toContain("3(x - 2)");
      expect(data!.text).toMatch(/^<<<DATA QUESTION boundary="[a-z0-9]+">>>/);
      expect(data!.text).toContain("3(x - 2)");
    }
  });
  it("send the photo only in the reading step", () => {
    expect(buildRead(PHOTO).parts.some((p) => p.type === "image")).toBe(true);
    for (const built of [buildSnapHint({ question: QUESTION, earlier: [], rung: 2 }), buildSolve(QUESTION), buildVerify(QUESTION)]) {
      expect(built.parts.some((p) => p.type === "image")).toBe(false);
    }
  });
  it("tell the model which hint it is writing and never to give the answer", () => {
    const third = buildSnapHint({ question: QUESTION, earlier: ["one", "two"], rung: 3 });
    expect((third.parts[0] as { text: string }).text).toMatch(/hint 3 of at most 3/i);
    expect(third.system).toMatch(/never gives the final answer/i);
  });
});

describe("reading the photo", () => {
  it("reads on the cloud vision model online, with low thinking and room to think", async () => {
    const { adapter, calls } = fake(() => QUESTION);
    const out = await readPhoto(kernelFor(adapter), PHOTO);
    expect(out).toMatchObject({ status: "read", question: QUESTION });
    if (out.status === "read") expect(out.trace).toMatchObject({ kind: "hint", target: "cloud" });
    expect(calls[0]!.mode).toBe("ONLY_IN_CLOUD");
    expect(calls[0]!.thinking).toBe("low");
    expect(calls[0]!.maxOutputTokens).toBeGreaterThanOrEqual(1024);
    expect(calls[0]!.parts.some((p) => p.type === "image")).toBe(true);
  });

  it("reads on the device in a device-only workspace with a model, and nothing goes to the cloud", async () => {
    const { adapter, calls } = fake(() => QUESTION);
    const out = await readPhoto(kernelFor(adapter, { policyDeviceOnly: true }), PHOTO);
    expect(out.status === "read" && out.trace.target).toBe("device");
    expect(calls.every((c) => c.mode === "ONLY_ON_DEVICE")).toBe(true);
  });

  it("goes to the cloud on a phone, with no on-device model", async () => {
    const { adapter } = fake(() => QUESTION);
    const out = await readPhoto(kernelFor(adapter, { device: "unavailable" }), PHOTO);
    expect(out.status === "read" && out.trace.target).toBe("cloud");
  });

  it("tells 'no question' (with what it saw) apart from an empty reply", async () => {
    const { adapter } = fake(() => "NO_QUESTION: a photo of a cat on a sofa");
    expect(await readPhoto(kernelFor(adapter), PHOTO)).toMatchObject({ status: "no-question", seen: "a photo of a cat on a sofa" });
    expect(parseRead(" “Find $2+2$” ")).toEqual({ kind: "question", text: "Find $2+2$" });
    expect(parseRead("")).toEqual({ kind: "empty" });
    expect(parseRead("UNREADABLE")).toEqual({ kind: "no-question", seen: "" });
    expect(parseRead("**NO_QUESTION:** a sunset")).toEqual({ kind: "no-question", seen: "a sunset" });
  });

  it("asks once more after an empty reply, and only then says so", async () => {
    const once = fake((_req, call) => (call === 0 ? "" : QUESTION));
    expect(await readPhoto(kernelFor(once.adapter), PHOTO)).toMatchObject({ status: "read", question: QUESTION });
    expect(once.calls).toHaveLength(2);
    const twice = fake(() => "");
    expect((await readPhoto(kernelFor(twice.adapter), PHOTO)).status).toBe("empty");
    expect(twice.calls).toHaveLength(2);
  });

  it("goes offline between choosing the cloud and running: reads on the device instead (MD-475)", async () => {
    const { adapter, calls } = fake(() => QUESTION);
    let online = true;
    const kernel = createKernel({ adapter, env: () => testEnv({ online }), limits: { buckets: false, retry: false } });
    const plan = kernel.plan.bind(kernel);
    // The plan is made online; by the time it runs, the connection is gone.
    kernel.plan = (task) => {
      const decision = plan(task);
      online = false;
      return decision;
    };
    const out = await readPhoto(kernel, PHOTO);
    expect(out.status === "read" && out.trace.target).toBe("device");
    expect(calls.every((c) => c.mode === "ONLY_ON_DEVICE")).toBe(true);
  });

  it("a model error is a failure, not 'unclear'", async () => {
    const { adapter } = fake(() => new Error("500 internal"));
    expect((await readPhoto(kernelFor(adapter, { device: "unavailable" }), PHOTO)).status).toBe("failed");
  });

  it("waits in the queue offline when there is no device model", async () => {
    const { adapter, calls } = fake(() => QUESTION);
    const out = await readPhoto(kernelFor(adapter, { online: false, device: "unavailable" }), PHOTO);
    expect(out.status).toBe("queued");
    expect(calls).toHaveLength(0);
  });

  it("offline with a device model that cannot take the photo: says it needs a connection (asked of the SDK, not bypassed)", async () => {
    const { adapter, calls } = fake(() => QUESTION, false);
    const out = await readPhoto(kernelFor(adapter, { online: false }), PHOTO);
    expect(out.status).toBe("needs-connection");
    expect(calls[0]!.mode).toBe("ONLY_ON_DEVICE");
  });

  it("offline with a device model that takes images: reads on the device", async () => {
    const { adapter } = fake(() => QUESTION, true);
    const out = await readPhoto(kernelFor(adapter, { online: false }), PHOTO);
    expect(out.status === "read" && out.trace.target).toBe("device");
  });

  it("is refused in a device-only workspace with no model, and sends nothing", async () => {
    const { adapter, calls } = fake(() => QUESTION);
    const out = await readPhoto(kernelFor(adapter, { policyDeviceOnly: true, device: "unavailable" }), PHOTO);
    expect(out).toEqual({ status: "blocked", code: "NEEDS_LOCAL_MODEL" });
    expect(calls).toHaveLength(0);
  });
});

describe("hints", () => {
  it("are written on the device, online or offline, and typed problems need no photo", async () => {
    for (const online of [true, false]) {
      const { adapter, calls } = fake(() => "Which operation undoes the + 4?");
      const out = await writeHint(kernelFor(adapter, { online }), { question: QUESTION, earlier: [] });
      expect(out).toMatchObject({ status: "hint", text: "Which operation undoes the + 4?", refused: 0 });
      if (out.status === "hint") expect(out.trace?.target).toBe("device");
      expect(calls[0]!.parts.some((p) => p.type === "image")).toBe(false);
    }
  });

  it("are numbered by the hints already shown", async () => {
    const { adapter, calls } = fake(() => "Now divide both sides by 3.");
    await writeHint(kernelFor(adapter), { question: QUESTION, earlier: ["first", "second"] });
    expect(text(calls[0]!)).toMatch(/hint 3 of at most 3/i);
    expect(text(calls[0]!)).toContain("1. first");
  });

  it("never reach a fourth", async () => {
    const { adapter, calls } = fake(() => "a hint");
    expect((await writeHint(kernelFor(adapter), { question: QUESTION, earlier: Array(MAX_HINTS).fill("h") })).status).toBe("failed");
    expect(calls).toHaveLength(0);
  });

  it("that give the answer away are written again, and the answer is never shown", async () => {
    const { adapter, calls } = fake((_req, call) => (call === 0 ? "So x = 7." : "Try undoing the + 4 first."));
    const out = await writeHint(kernelFor(adapter), { question: QUESTION, earlier: [] });
    expect(out).toMatchObject({ status: "hint", text: "Try undoing the + 4 first.", refused: 1 });
    expect(calls).toHaveLength(2);
    expect(text(calls[1]!)).toMatch(/gave the answer away/);
  });

  it("are replaced by a fixed nudge, with no model badge, when the model gives the answer twice", async () => {
    const { adapter } = fake(() => "The answer is 7.");
    const out = await writeHint(kernelFor(adapter), { question: QUESTION, earlier: [] });
    expect(out.status).toBe("hint");
    if (out.status !== "hint") return;
    expect(out.trace).toBeNull();
    expect(out.refused).toBe(2);
    expect(stateFinalAnswer(out.text)).toBe(false);
  });

  it("are also checked against the worked answer once it is known", async () => {
    const { adapter } = fake((_req, call) => (call === 0 ? "Add 2 to 5 and you get 7." : "What is left after you divide by 3?"));
    const out = await writeHint(kernelFor(adapter), { question: QUESTION, earlier: [], knownAnswer: "7" });
    expect(out).toMatchObject({ status: "hint", text: "What is left after you divide by 3?", refused: 1 });
  });

  it("offline with no device model wait in the queue, and nothing runs", async () => {
    const { adapter, calls } = fake(() => "hint");
    const out = await writeHint(kernelFor(adapter, { online: false, device: "unavailable" }), { question: QUESTION, earlier: [] });
    expect(out.status).toBe("queued");
    expect(calls).toHaveLength(0);
  });

  it("in a device-only workspace never leave the device", async () => {
    const traces: Trace[] = [];
    const { adapter } = fake(() => "Which operation undoes the + 4?");
    await writeHint(kernelFor(adapter, { policyDeviceOnly: true }, traces), { question: QUESTION, earlier: [] });
    expect(traces.length).toBeGreaterThan(0);
    expect(traces.every((t) => t.target === "device")).toBe(true);
  });
});

const SOLUTION = "1. Take 4 from both sides: $3(x - 2) = 15$\n2. Divide by 3: $x - 2 = 5$\n3. Add 2: $x = 7$\n\nAnswer: 7";
const solveFake = (verifyValue: number | string, codeRuns = 1, solutionText = SOLUTION) =>
  fake((req) => {
    if (req.system?.includes("solve one numeric question independently")) {
      return { text: JSON.stringify({ value: verifyValue }), codeExecutions: Array.from({ length: codeRuns }, () => ({ code: "print(7)", output: String(verifyValue), outcome: "ok" as const })) };
    }
    return { text: solutionText, codeExecutions: [{ code: "print(3*(7-2)+4)", output: "19", outcome: "ok" as const }] };
  });

describe("the worked solution", () => {
  it("is a cloud `solve` task with code execution, checked by an independent run of the calculation", async () => {
    const { adapter, calls } = solveFake(7);
    const out = await solve(kernelFor(adapter), QUESTION);
    expect(out.status).toBe("solution");
    if (out.status !== "solution") return;
    expect(out.solution.answer).toBe("7");
    expect(out.solution.trace).toMatchObject({ kind: "solve", target: "cloud" });
    expect(out.solution.check).toMatchObject({ status: "confirmed", computed: "7" });
    expect(calls[0]).toMatchObject({ mode: "ONLY_IN_CLOUD", codeExecution: true });
    // The check solves the question again; it is never shown the worked answer.
    expect(text(calls[1]!)).not.toContain("Answer: 7");
    expect(calls[1]!.codeExecution).toBe(true);
  });

  it("reports a disagreement instead of a success", async () => {
    const { adapter } = solveFake(8);
    const out = await solve(kernelFor(adapter), QUESTION);
    expect(out.status === "solution" && out.solution.check.status).toBe("mismatch");
  });

  it("does not confirm when the model's reported value differs from what its code printed", () => {
    const conflicted = fake((req) =>
      req.system?.includes("solve one numeric question independently")
        ? { text: JSON.stringify({ value: 7 }), codeExecutions: [{ code: "print(8)", output: "8", outcome: "ok" as const }] }
        : { text: SOLUTION },
    );
    return solve(kernelFor(conflicted.adapter), QUESTION).then((out) => {
      expect(out.status === "solution" && out.solution.check.status).toBe("unchecked");
    });
  });

  it("does not claim a check when no code ran or the answer is not a number", async () => {
    const noCode = await solve(kernelFor(solveFake(7, 0).adapter), QUESTION);
    expect(noCode.status === "solution" && noCode.solution.check).toMatchObject({ status: "unchecked", reason: "no-code-run" });
    const words = fake(() => ({ text: "1. Photosynthesis makes sugar.\n\nAnswer: glucose" }));
    const out = await solve(kernelFor(words.adapter), "What sugar does photosynthesis make?");
    expect(out.status === "solution" && out.solution.check).toMatchObject({ status: "unchecked", reason: "no-number" });
    expect(words.calls).toHaveLength(1);
  });

  it("checks an answer written as 'x = 7' like the bare number", async () => {
    const { adapter } = fake((req) =>
      req.system?.includes("solve one numeric question independently")
        ? { text: JSON.stringify({ value: 7 }), codeExecutions: [{ code: "print(7)", output: "7", outcome: "ok" as const }] }
        : { text: `1. Solve.

Answer: x = 7`, codeExecutions: [{ code: "print(7)", output: "7", outcome: "ok" as const }] },
    );
    const out = await solve(kernelFor(adapter), QUESTION);
    expect(out.status === "solution" && out.solution.check.status).toBe("confirmed");
  });

  it("accepts rounding in the last digit", async () => {
    const out = await solve(kernelFor(solveFake(7.0000000001).adapter), QUESTION);
    expect(out.status === "solution" && out.solution.check.status).toBe("confirmed");
  });

  it("waits offline and sends nothing", async () => {
    const { adapter, calls } = solveFake(7);
    const out = await solve(kernelFor(adapter, { online: false }), QUESTION);
    expect(out.status).toBe("queued");
    expect(calls).toHaveLength(0);
  });

  it("is refused when the cloud allowance is used up, or the workspace is device-only", async () => {
    const { adapter, calls } = solveFake(7);
    expect(await solve(kernelFor(adapter, { cloudBudgetExhausted: true }), QUESTION)).toEqual({ status: "blocked", code: "CLOUD_LIMIT_REACHED" });
    expect(await solve(kernelFor(adapter, { policyDeviceOnly: true }), QUESTION)).toEqual({ status: "blocked", code: "NEEDS_CLOUD_BUT_DEVICE_ONLY" });
    expect(calls).toHaveLength(0);
  });

  it("does not confirm the same number in another unit", async () => {
    const speed = (unit: string | undefined, stated = "Answer: 7 m/s") =>
      fake((req) =>
        req.system?.includes("solve one numeric question independently")
          ? { text: JSON.stringify({ value: 7, ...(unit ? { unit } : {}) }), codeExecutions: [{ code: "print(7)", output: "7", outcome: "ok" as const }] }
          : { text: `1. Divide.

${stated}`, codeExecutions: [{ code: "print(7)", output: "7", outcome: "ok" as const }] },
      ).adapter;
    const check = async (adapter: ModelAdapter) => {
      const out = await solve(kernelFor(adapter), "How fast?");
      return out.status === "solution" ? out.solution.check : null;
    };
    expect(await check(speed("m/s"))).toMatchObject({ status: "confirmed" });
    expect(await check(speed("meters per second"))).toMatchObject({ status: "confirmed" });
    expect(await check(speed("km/h"))).toMatchObject({ status: "mismatch", computed: "7 km/h" });
    expect(await check(speed(undefined))).toMatchObject({ status: "confirmed" });
    expect(await check(speed("cm", "Answer: 7 m"))).toMatchObject({ status: "mismatch" });
    expect(await check(speed("m", "Answer: 7"))).toMatchObject({ status: "confirmed" });
  });

  it("reads the last Answer: line", () => {
    expect(answerOf("Answer: 3\nmore\n**Answer:** 7 m/s")).toBe("7 m/s");
    expect(answerOf("no final line")).toBeNull();
  });
});

describe("isSingleNumber", () => {
  it("accepts one number with a short unit and refuses lists and expressions", () => {
    for (const ok of ["7", "-2.5", "7 m/s", "1,200 kg", "1/2", "3 x 10^8 m"]) expect(isSingleNumber(ok)).toBe(true);
    for (const no of ["x = 7 or x = -3", "2x + 3", "7, 3", "glucose", "7 or 3"]) expect(isSingleNumber(no)).toBe(false);
  });
});

describe("hint text", () => {
  it("drops a Hint N label the model put in front, and quotes", () => {
    expect(clean("Hint 2: Subtract 4 from both sides.")).toBe("Subtract 4 from both sides.");
    expect(clean("**Hint 1** - Think about inverse operations.")).toBe("Think about inverse operations.");
    expect(clean("\"Which operation undoes the + 4?\"")).toBe("Which operation undoes the + 4?");
    expect(clean("**Hint 1:** Think about inverse operations.")).toBe("Think about inverse operations.");
    expect(clean("Hint 3 of 3: Check by substituting.")).toBe("Check by substituting.");
    expect(clean("## Hint 1 — Undo the addition first.")).toBe("Undo the addition first.");
    expect(clean("Hint 2, start by isolating the term with x.")).toBe("start by isolating the term with x.");
    expect(clean("Hint 3; try subtracting 3 from both sides.")).toBe("try subtracting 3 from both sides.");
    expect(clean("Hinting at the idea of balance")).toBe("Hinting at the idea of balance");
  });
});

describe("units", () => {
  it("are compared without case, spacing, plurals or aliases", () => {
    expect(normalizeUnit("Meters")).toBe("m");
    expect(normalizeUnit("m / s")).toBe("m/s");
    expect(normalizeUnit("meters per second")).toBe("m/s");
    expect(normalizeUnit("percent")).toBe("%");
    expect(normalizeUnit("ms")).toBe("ms");
    expect(unitsDisagree("cm", "m")).toBe(true);
    expect(unitsDisagree("m", "meters")).toBe(false);
    expect(unitsDisagree(null, "m")).toBe(false);
  });
  it.each([
    ["mL", "milliliters"], ["m²", "square meters"], ["m/s²", "meters per second squared"], ["kg m/s²", "newtons"], ["°C", "degrees Celsius"], ["mol", "moles"],
    ["Hz", "hertz"], ["kJ", "kilojoules"], ["Pa", "pascals"], ["K", "kelvin"], ["km/h", "kph"], ["mph", "miles per hour"], ["feet", "ft"], ["unit", "units"], ["Ω", "ohms"], ["$", "dollars"], ["%", "percent"], ["m s^-1", "m/s"],
  ])("never calls %s against %s a disagreement (unknown or equal units)", (a, b) => {
    expect(unitsDisagree(a, b)).toBe(false);
  });
});

describe("withoutAssignment", () => {
  it("drops one leading variable so 'x = 7' counts as a number", () => {
    for (const [given, bare] of [["x = 7", "7"], ["v=-2.5 m/s", "-2.5 m/s"], ["t_1 = 3 s", "3 s"]] as const) {
      expect(withoutAssignment(given)).toBe(bare);
      expect(isSingleNumber(withoutAssignment(given))).toBe(true);
    }
  });
  it("leaves several answers and expressions alone", () => {
    for (const no of ["x = 7 or x = -3", "y = 2x + 3", "x = a"]) expect(isSingleNumber(withoutAssignment(no))).toBe(false);
  });
});
