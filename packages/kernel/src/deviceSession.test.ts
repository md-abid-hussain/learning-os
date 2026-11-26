import { describe, expect, it } from "vitest";
import { createKernel, memoryQueue, type Task } from "./kernel";
import { DEVICE_SESSION_MESSAGE, DEVICE_SESSION_RETRY_MS, DeviceSessionError, isDeviceSessionError } from "./deviceSession";
import { createFakeAdapter, testEnv } from "./testing";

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
    for (const other of [new Error("boom"), new DOMException("x", "AbortError"), "text", null, Object.assign(new Error("quota"), { name: "InvalidStateError" })]) expect(isDeviceSessionError(other)).toBe(false);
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
