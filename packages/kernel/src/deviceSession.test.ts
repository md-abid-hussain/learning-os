import { describe, expect, it } from "vitest";
import { createKernel, memoryQueue, type Task } from "./kernel";
import { DEVICE_SESSION_MESSAGE, DEVICE_SESSION_RETRY_MS, DeviceSessionError, isDeviceSessionError } from "./deviceSession";
import { createFakeAdapter, testEnv } from "./testing";
import type { ModelAdapter } from "./types";

const sessionError = () => Object.assign(new Error("The device is unable to create a session to run the model. Please check the result of availability() first."), { name: "InvalidStateError" });
const task: Task = { kind: "explain", parts: [{ type: "text", text: "hi" }], privacy: "device-only" };

function setup(replies: (call: number) => Error | string) {
  let calls = 0;
  const sleeps: number[] = [];
  const adapter = createFakeAdapter(() => {
    const out = replies(calls);
    calls += 1;
    return typeof out === "string" ? { text: out, source: "device" } : out;
  });
  const kernel = createKernel({ adapter, env: () => testEnv({}), queue: memoryQueue(), limits: { buckets: false, retry: false }, sleep: async (ms) => void sleeps.push(ms) });
  return { kernel, adapter, sleeps };
}

describe("a device session that will not start", () => {
  it("is recognised by its name and message, and nothing else", () => {
    expect(isDeviceSessionError(sessionError())).toBe(true);
    expect(isDeviceSessionError(new Error("The device is unable to create a session"))).toBe(true);
    expect(isDeviceSessionError(Object.assign(new Error("An unknown error occurred: kErrorUnknown"), { name: "UnknownError" }))).toBe(true);
    for (const other of [Object.assign(new Error("An unknown error occurred: something else"), { name: "UnknownError" }), new Error("kErrorUnknown"), new Error("boom"), new DOMException("x", "AbortError"), "text", null, Object.assign(new Error("quota"), { name: "InvalidStateError" })]) expect(isDeviceSessionError(other)).toBe(false);
  });

  it("is tried once more after a short wait, and the second try's answer is the answer", async () => {
    const { kernel, adapter, sleeps } = setup((call) => (call === 0 ? sessionError() : "worked"));
    const result = await kernel.run(task);
    if (result.status !== "done") throw new Error("expected done");
    expect(result.text).toBe("worked");
    expect(adapter.calls).toHaveLength(2);
    expect(sleeps).toEqual([DEVICE_SESSION_RETRY_MS]);
  });

  it("fails twice with one plain sentence instead of the browser's text", async () => {
    const { kernel, adapter } = setup(() => sessionError());
    const failure = await kernel.run(task).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(DeviceSessionError);
    expect((failure as Error).message).toBe(DEVICE_SESSION_MESSAGE);
    expect(adapter.calls).toHaveLength(2);
  });

  it("does not retry an error that is not a session error", async () => {
    const { kernel, adapter, sleeps } = setup(() => new Error("device broke"));
    await expect(kernel.run(task)).rejects.toThrow("device broke");
    expect(adapter.calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });
});

describe("a device that will not start, where the task may move", () => {
  const movable: Task = { kind: "explain", parts: [{ type: "text", text: "hi" }] };

  function setupMovable(env: Parameters<typeof testEnv>[0] = {}) {
    const modes: string[] = [];
    const adapter = createFakeAdapter((req) => {
      modes.push(req.mode);
      return req.mode === "ONLY_ON_DEVICE" || req.mode === "PREFER_ON_DEVICE" ? sessionError() : { text: "cloud answer", source: "cloud" };
    });
    const kernel = createKernel({ adapter, env: () => testEnv(env), queue: memoryQueue(), limits: { buckets: false, retry: false }, sleep: async () => undefined });
    return { kernel, modes };
  }

  it("is answered once in the cloud after the retry, and the trace says why", async () => {
    const { kernel, modes } = setupMovable();
    const result = await kernel.run(movable);
    if (result.status !== "done") throw new Error("expected done");
    expect(result.text).toBe("cloud answer");
    expect(modes.filter((m) => m !== "ONLY_IN_CLOUD")).toHaveLength(2); // the device, tried twice
    expect(modes.filter((m) => m === "ONLY_IN_CLOUD")).toHaveLength(1);
    expect(result.trace).toMatchObject({ target: "cloud", plannedTarget: "device", fellBack: true, reason: "escalated-device-start" });
  });

  it("never moves a task that is itself device-only", async () => {
    const { kernel, modes } = setupMovable();
    const failure = await kernel.run({ ...movable, privacy: "device-only" }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(DeviceSessionError);
    expect(modes.every((m) => m !== "ONLY_IN_CLOUD")).toBe(true);
  });

  it.each([
    ["a device-only workspace", { policyDeviceOnly: true }],
    ["being offline", { online: false }],
    ["the cloud allowance used up", { cloudBudgetExhausted: true }],
  ])("keeps the plain sentence with %s, and never calls the cloud", async (_name, env) => {
    const { kernel, modes } = setupMovable(env);
    const failure = await kernel.run(movable).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(DeviceSessionError);
    expect(modes.every((m) => m !== "ONLY_IN_CLOUD")).toBe(true);
  });
});

describe("a busy model that says kErrorUnknown", () => {
  const busy = () => Object.assign(new Error("An unknown error occurred: kErrorUnknown"), { name: "UnknownError" });

  it("gets the same retry and then the same plain sentence", async () => {
    let calls = 0;
    const adapter = createFakeAdapter(() => {
      calls += 1;
      return busy();
    });
    const sleeps: number[] = [];
    const kernel = createKernel({ adapter, env: () => testEnv({}), queue: memoryQueue(), limits: { buckets: false, retry: false }, sleep: async (ms) => void sleeps.push(ms) });
    const failure = await kernel.run({ kind: "explain", parts: [{ type: "text", text: "hi" }], privacy: "device-only" }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(DeviceSessionError);
    expect(calls).toBe(2);
    expect(sleeps).toEqual([DEVICE_SESSION_RETRY_MS]);
  });

  it("moves to the cloud where the task may, and an unrelated unknown error is neither retried nor moved", async () => {
    const modes: string[] = [];
    const moving = createKernel({
      adapter: createFakeAdapter((req) => {
        modes.push(req.mode);
        return req.mode === "ONLY_IN_CLOUD" ? { text: "cloud answer", source: "cloud" } : busy();
      }),
      env: () => testEnv({}),
      queue: memoryQueue(),
      limits: { buckets: false, retry: false },
      sleep: async () => undefined,
    });
    const result = await moving.run({ kind: "explain", parts: [{ type: "text", text: "hi" }] });
    if (result.status !== "done") throw new Error("expected done");
    expect(result.trace).toMatchObject({ target: "cloud", reason: "escalated-device-start" });

    let calls = 0;
    const other = createKernel({
      adapter: createFakeAdapter(() => (calls += 1, Object.assign(new Error("An unknown error occurred: other"), { name: "UnknownError" }))),
      env: () => testEnv({}),
      queue: memoryQueue(),
      limits: { buckets: false, retry: false },
      sleep: async () => undefined,
    });
    await expect(other.run({ kind: "explain", parts: [{ type: "text", text: "hi" }] })).rejects.toThrow("other");
    expect(calls).toBe(1);
  });
});

describe("a busy model after text has already streamed", () => {
  const busy = () => Object.assign(new Error("An unknown error occurred: kErrorUnknown"), { name: "UnknownError" });

  it("is not retried or moved: what the person has read stays the answer's start", async () => {
    let calls = 0;
    const adapter: ModelAdapter = {
      async generate(_req, onChunk) {
        calls += 1;
        onChunk?.("The first words");
        throw busy();
      },
    };
    const kernel = createKernel({ adapter, env: () => testEnv({}), queue: memoryQueue(), limits: { buckets: false, retry: false }, sleep: async () => undefined });
    const seen: string[] = [];
    const failure = await kernel.run({ kind: "explain", parts: [{ type: "text", text: "hi" }] }, (t) => seen.push(t)).catch((e: unknown) => e);
    expect(failure).not.toBeInstanceOf(DeviceSessionError);
    expect(calls).toBe(1);
    expect(seen).toEqual(["The first words"]);
  });

  it("a second try that streams text and then fails is not moved either", async () => {
    let calls = 0;
    const adapter: ModelAdapter = {
      async generate(_req, onChunk) {
        calls += 1;
        if (calls === 1) throw busy();
        onChunk?.("Some words");
        throw busy();
      },
    };
    const kernel = createKernel({ adapter, env: () => testEnv({}), queue: memoryQueue(), limits: { buckets: false, retry: false }, sleep: async () => undefined });
    const failure = await kernel.run({ kind: "explain", parts: [{ type: "text", text: "hi" }] }).catch((e: unknown) => e);
    expect(failure).not.toBeInstanceOf(DeviceSessionError);
    expect(calls).toBe(2);
  });
});
