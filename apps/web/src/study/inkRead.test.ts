import { KernelError, StructuredOutputError, createKernel, type Env, type GenerateRequest } from "@learning-os/kernel";
import { describe, expect, it } from "vitest";
import { createFakeAdapter, testEnv } from "../../../../packages/kernel/src/testing";
import { InkReadSchema, answerFromLines, readInk, readInkTask } from "./inkRead";

const image = { mimeType: "image/png" as const, base64: "iVBORw0KGgo=" };
const reading = (lines: [string, number][], readable = true) => JSON.stringify({ readable, lines: lines.map(([text, confidence]) => ({ text, confidence })) });
const sure = reading([["3x + 4 = 19", 0.95], ["3x = 15", 0.9]]);
const unsure = reading([["3x + 4 = 19", 0.9], ["3x = 1S", 0.3]]);

/** A fake model that says where it ran from the request's mode, like the real adapter does. */
function setup(reply: (req: GenerateRequest, call: number) => string, env: Partial<Env> = {}) {
  const adapter = createFakeAdapter((req, call) => ({ text: reply(req, call), source: req.mode === "ONLY_IN_CLOUD" ? "cloud" : "device" }));
  const kernel = createKernel({ adapter, env: () => testEnv(env), limits: { buckets: false, retry: false } });
  return { adapter, kernel };
}

describe("the reading schema", () => {
  it("accepts lines with confidence, and an unreadable page with none", () => {
    expect(InkReadSchema.safeParse(JSON.parse(sure)).success).toBe(true);
    expect(InkReadSchema.safeParse({ readable: false, lines: [] }).success).toBe(true);
  });
  it.each([
    ["readable with no lines", { readable: true, lines: [] }],
    ["a confidence above 1", { readable: true, lines: [{ text: "x", confidence: 2 }] }],
    ["a blank line", { readable: true, lines: [{ text: "  ", confidence: 0.5 }] }],
    ["no readable flag", { lines: [{ text: "x", confidence: 0.5 }] }],
  ])("refuses %s", (_n, value) => expect(InkReadSchema.safeParse(value).success).toBe(false));
});

describe("the task", () => {
  it("is a grade.ink task carrying the picture as an image part, with the schema, and never waits offline", () => {
    const task = readInkTask(image);
    expect(task.kind).toBe("grade.ink");
    expect(task.parts.some((p) => p.type === "image" && p.base64 === image.base64)).toBe(true);
    expect(task.schema).toBeTruthy();
    expect(task.queueIfOffline).toBe(false);
  });
});

describe("readInk through the Kernel", () => {
  it("reads on the device first and reports where it ran", async () => {
    const { kernel, adapter } = setup(() => sure);
    const result = await readInk(kernel, image);
    expect(result).toMatchObject({ status: "done", readable: true, unsure: false, escalated: false, hardLines: [] });
    if (result.status !== "done") throw new Error();
    expect(result.trace).toMatchObject({ kind: "grade.ink", target: "device" });
    expect(adapter.calls).toHaveLength(1);
    expect(adapter.calls[0]!.mode).not.toBe("ONLY_IN_CLOUD");
    expect(adapter.calls[0]!.parts.some((p) => p.type === "image")).toBe(true);
  });

  it("says which lines are hard to read, and stays on the device when it was not told to move", async () => {
    const { kernel, adapter } = setup(() => unsure);
    const result = await readInk(kernel, image);
    expect(result).toMatchObject({ status: "done", unsure: true, hardLines: [2], escalated: false });
    expect(adapter.calls).toHaveLength(1);
  });

  it("moves an unsure device read to the cloud when allowed, and the trace says why", async () => {
    const { kernel, adapter } = setup((req) => (req.mode === "ONLY_IN_CLOUD" ? sure : unsure));
    const result = await readInk(kernel, image, { autoEscalate: true });
    expect(result).toMatchObject({ status: "done", unsure: false, escalated: true });
    if (result.status !== "done") throw new Error();
    expect(result.trace).toMatchObject({ target: "cloud", reason: "escalated-low-confidence" });
    expect(adapter.calls.map((c) => c.mode === "ONLY_IN_CLOUD")).toEqual([false, true]);
  });

  it("moves an unreadable device read to the cloud", async () => {
    const { kernel } = setup((req) => (req.mode === "ONLY_IN_CLOUD" ? sure : reading([], false)));
    const result = await readInk(kernel, image, { autoEscalate: true });
    expect(result).toMatchObject({ status: "done", readable: true, escalated: true });
  });

  it("stays on the device offline and says it is unsure", async () => {
    const { kernel, adapter } = setup(() => unsure, { online: false });
    const result = await readInk(kernel, image, { autoEscalate: true });
    expect(result).toMatchObject({ status: "done", unsure: true, escalated: false });
    expect(adapter.calls).toHaveLength(1);
  });

  it("stays on the device under a device-only workspace policy", async () => {
    const { kernel, adapter } = setup(() => unsure, { policyDeviceOnly: true });
    expect(await readInk(kernel, image, { autoEscalate: true })).toMatchObject({ status: "done", unsure: true, escalated: false });
    expect(adapter.calls.every((c) => c.mode !== "ONLY_IN_CLOUD")).toBe(true);
  });

  it("stays on the device when the cloud allowance is used up", async () => {
    const { kernel } = setup(() => unsure, { cloudBudgetExhausted: true });
    expect(await readInk(kernel, image, { autoEscalate: true })).toMatchObject({ status: "done", escalated: false });
  });

  it("keeps the device read when the cloud read fails, and when the cloud cannot read it either", async () => {
    const failing = setup((req) => {
      if (req.mode === "ONLY_IN_CLOUD") throw new Error("boom");
      return unsure;
    });
    expect(await readInk(failing.kernel, image, { autoEscalate: true })).toMatchObject({ status: "done", unsure: true, escalated: false });
    const blank = setup((req) => (req.mode === "ONLY_IN_CLOUD" ? reading([], false) : unsure));
    expect(await readInk(blank.kernel, image, { autoEscalate: true })).toMatchObject({ status: "done", readable: true, escalated: false });
  });

  it("repairs invalid output once, and moves to the cloud when the device is still invalid", async () => {
    const repaired = setup((_req, call) => (call === 0 ? "not json at all" : sure));
    expect(await readInk(repaired.kernel, image)).toMatchObject({ status: "done", repaired: true });
    const moved = setup((req) => (req.mode === "ONLY_IN_CLOUD" ? sure : "nope"));
    const result = await readInk(moved.kernel, image);
    expect(result).toMatchObject({ status: "done", escalated: false });
    if (result.status !== "done") throw new Error();
    expect(result.trace).toMatchObject({ target: "cloud", reason: "escalated-invalid-output" });
  });

  it("fails plainly when the output is unusable everywhere", async () => {
    const { kernel } = setup(() => "nope");
    await expect(readInk(kernel, image)).rejects.toBeInstanceOf(StructuredOutputError);
  });

  it("asks the cloud on request, and keeps a cloud-only read off the device", async () => {
    const { kernel, adapter } = setup(() => sure);
    const result = await readInk(kernel, image, { cloud: true });
    expect(result).toMatchObject({ status: "done" });
    expect(adapter.calls.every((c) => c.mode === "ONLY_IN_CLOUD")).toBe(true);
  });

  it.each([
    ["offline", { online: false }, "offline"],
    ["a device-only policy", { policyDeviceOnly: true }, "device-only"],
    ["the allowance used up", { cloudBudgetExhausted: true }, "cloud-limit"],
  ] as const)("refuses a cloud read under %s without calling a model", async (_n, env, why) => {
    const { kernel, adapter } = setup(() => sure, env);
    expect(await readInk(kernel, image, { cloud: true })).toEqual({ status: "stayed", why });
    expect(adapter.calls).toHaveLength(0);
  });

  it("is refused outright when there is no model anywhere", async () => {
    const { kernel } = setup(() => sure, { online: false, device: "unavailable" });
    await expect(readInk(kernel, image)).rejects.toBeInstanceOf(KernelError);
  });

  it("keeps a picture off the cloud when the task is device-only", async () => {
    const { kernel, adapter } = setup(() => unsure);
    await readInk(kernel, image, { privacy: "device-only", autoEscalate: true });
    expect(adapter.calls.every((c) => c.mode !== "ONLY_IN_CLOUD")).toBe(true);
  });
});

describe("the confirmed answer", () => {
  it("is the fixed lines, one per line, blanks dropped", () => {
    expect(answerFromLines(["x = 7 ", "", "  y = 2"])).toBe("x = 7\ny = 2");
    expect(answerFromLines(["", " "])).toBe("");
  });
});
