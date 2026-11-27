import { describe, expect, it } from "vitest";
import { createKernel, memoryQueue, type Task } from "./kernel";
import { classifyCloudError, CloudTimeout, isRetryable, RateLimitedError } from "./ratelimit";
import { createFakeAdapter, testEnv } from "./testing";
import type { Env } from "./types";

const withStatus = (status: number, message: string) => Object.assign(new Error(message), { status });
const ERRORS: [string, Error, string][] = [
  ["a 403 (App Check or sign-in)", withStatus(403, "Forbidden"), "auth"],
  ["an App Check refusal without a status", new Error("AI: App Check token invalid"), "auth"],
  ["a daily quota", withStatus(429, "Quota exceeded: requests per day"), "quota"],
  ["a 500", withStatus(500, "Internal error"), "server"],
  ["a 503", withStatus(503, "Service unavailable"), "server"],
  ["the network", new Error("Failed to fetch"), "network"],
  ["something unknown", new Error("boom"), "other"],
];

const slow: Partial<Env> = { deviceSpeed: "slow" };
const interactive = (extra: Partial<Task> = {}): Task => ({ kind: "teachback", parts: [{ type: "text", text: "check this" }], ...extra });

function setup(cloudError: Error | ((call: number) => Error | string), env: Partial<Env> = slow, deviceReply: string | Error = "device answer") {
  let cloudCalls = 0;
  const adapter = createFakeAdapter((req) => {
    if (req.mode === "ONLY_IN_CLOUD" || req.mode === "PREFER_IN_CLOUD") {
      const out = typeof cloudError === "function" ? cloudError(cloudCalls) : cloudError;
      cloudCalls += 1;
      return out;
    }
    return deviceReply instanceof Error ? deviceReply : { text: deviceReply, source: "device" };
  });
  const kernel = createKernel({ adapter, env: () => testEnv(env), queue: memoryQueue(), limits: { buckets: false, retry: false } });
  return { adapter, kernel, cloudCalls: () => cloudCalls };
}

describe("a cloud call that fails for good, for a kind the device can do", () => {
  it("is planned for the cloud because the device is slow (the case being guarded)", () => {
    // ONLY_IN_CLOUD, so a cloud failure reaches the Kernel's own fallback instead of the SDK's silent one.
    expect(setup(new Error("x")).kernel.plan(interactive())).toMatchObject({ action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", reason: "device-too-slow" });
  });

  it.each(ERRORS)("%s runs once on the device and says so in the trace", async (_name, error, cls) => {
    const { kernel, adapter } = setup(error);
    const result = await kernel.run(interactive());
    if (result.status !== "done") throw new Error("expected done");
    expect(result.text).toBe("device answer");
    expect(adapter.calls).toHaveLength(2);
    expect(result.trace).toMatchObject({ target: "device", plannedTarget: "cloud", fellBack: true, reason: "cloud-failed", cloudError: cls });
    expect(JSON.stringify(result.trace)).not.toContain(error.message);
  });

  it("does not loop: a failing device after a failing cloud ends with the cloud's error and two calls in all", async () => {
    const { kernel, adapter } = setup(withStatus(403, "Forbidden"), slow, new Error("device broke"));
    await expect(kernel.run(interactive())).rejects.toThrow("Forbidden");
    expect(adapter.calls).toHaveLength(2);
  });

  it("tells the caller about the switch and then that the wait is over", async () => {
    const { kernel } = setup(withStatus(403, "Forbidden"));
    const waits: unknown[] = [];
    await kernel.run(interactive({ onWait: (w) => waits.push(w) }));
    expect(waits).toEqual([{ reason: "fallback" }, undefined]);
  });

  it("works for a busy model that stayed busy through the retries", async () => {
    const { kernel } = setup(new RateLimitedError(3, new Error("busy")));
    const result = await kernel.run(interactive());
    expect(result).toMatchObject({ status: "done", trace: { target: "device", cloudError: "busy" } });
  });

  it("does nothing when the learner stopped it", async () => {
    const controller = new AbortController();
    const { kernel, adapter } = setup(() => {
      controller.abort();
      return Object.assign(new Error("Aborted"), { name: "AbortError" });
    });
    await expect(kernel.run(interactive({ signal: controller.signal }))).rejects.toThrow();
    expect(adapter.calls).toHaveLength(1);
  });

  it("is not used when the device is not ready (nothing to answer with)", async () => {
    const { kernel, adapter } = setup(withStatus(503, "down"), { device: "unavailable" });
    await expect(kernel.run(interactive())).rejects.toThrow("down");
    expect(adapter.calls).toHaveLength(1);
  });
});

describe("kinds and rules the fallback must not touch", () => {
  it("a cloud-only kind has no device to fall back to", async () => {
    const { kernel, adapter } = setup(withStatus(503, "down"));
    await expect(kernel.run({ kind: "chat", parts: [{ type: "text", text: "hi" }] })).rejects.toThrow("down");
    expect(adapter.calls).toHaveLength(1);
    expect(adapter.calls[0]!.mode).toBe("ONLY_IN_CLOUD");
  });

  it("a task whose needs force the cloud (a tool) is not moved to the device", async () => {
    const { kernel, adapter } = setup(withStatus(503, "down"));
    await expect(kernel.run(interactive({ codeExecution: true }))).rejects.toThrow("down");
    expect(adapter.calls).toHaveLength(1);
  });

  it("a device-only task never calls the cloud, so a device failure is simply the failure", async () => {
    const { kernel, adapter, cloudCalls } = setup(new Error("unused"), slow, new Error("device broke"));
    await expect(kernel.run(interactive({ privacy: "device-only" }))).rejects.toThrow("device broke");
    expect(cloudCalls()).toBe(0);
    expect(adapter.calls).toHaveLength(1);
  });

  it("a device-first run that fails is not retried in the cloud by this rule", async () => {
    const { kernel, adapter } = setup(new Error("unused"), { deviceSpeed: "fast" }, new Error("device broke"));
    await expect(kernel.run(interactive())).rejects.toThrow("device broke");
    expect(adapter.calls).toHaveLength(1);
  });

  it("a move to the cloud that the learner asked for (low confidence) that fails does not bounce back to the device", async () => {
    const { kernel, adapter } = setup(withStatus(403, "Forbidden"), { deviceSpeed: "fast" });
    await expect(kernel.run(interactive({ escalation: "low-confidence" }))).rejects.toThrow();
    // The device already answered this check: an answer from it would pass for the cloud's second look.
    expect(adapter.calls.filter((c) => c.mode !== "ONLY_IN_CLOUD" && c.mode !== "PREFER_IN_CLOUD")).toHaveLength(0);
  });
});

describe("classifying a cloud failure", () => {
  it("never mistakes an abort or a plain message for an auth or quota failure", () => {
    expect(classifyCloudError(new Error("hello"))).toBe("other");
    expect(classifyCloudError(withStatus(400, "Bad request: exceeded 500 tokens"))).toBe("other");
    expect(classifyCloudError(withStatus(404, "Not found"))).toBe("other");
  });
});

describe("the device answering after a cloud failure is final", () => {
  it("is not moved back to the cloud when it gives no first word in time", async () => {
    let t = 0;
    const adapter = createFakeAdapter((req) => (req.mode === "ONLY_IN_CLOUD" || req.mode === "PREFER_IN_CLOUD" ? withStatus(403, "Forbidden") : new Promise<never>(() => {})));
    const kernel = createKernel({ adapter, env: () => testEnv(slow), queue: memoryQueue(), limits: { buckets: false, retry: false }, firstWordLimitMs: 20 } as never);
    void t;
    await expect(kernel.run(interactive())).rejects.toThrow();
    // cloud once, device once: the device's silence does not send it back to the cloud.
    expect(adapter.calls.filter((c) => c.mode === "ONLY_IN_CLOUD" || c.mode === "PREFER_IN_CLOUD")).toHaveLength(1);
  });
  it("is not sent to the cloud again by an invalid structured answer", async () => {
    const { runStructured } = await import("./structured");
    const { z } = await import("zod");
    const adapter = createFakeAdapter((req) => (req.mode === "ONLY_IN_CLOUD" || req.mode === "PREFER_IN_CLOUD" ? withStatus(403, "Forbidden") : { text: "not json", source: "device" }));
    const kernel = createKernel({ adapter, env: () => testEnv(slow), queue: memoryQueue(), limits: { buckets: false, retry: false } });
    await expect(runStructured(kernel, interactive(), z.object({ a: z.number() }))).rejects.toMatchObject({ name: "StructuredOutputError" });
    // first answer and the repair each try the cloud once and fall back once; no third, cloud-bound call.
    expect(adapter.calls.filter((c) => c.mode === "ONLY_IN_CLOUD" || c.mode === "PREFER_IN_CLOUD")).toHaveLength(2);
  });
});

describe("a task that carries an escalation but was only sent to the cloud because the device is slow", () => {
  it("still falls back to the device when the cloud fails", async () => {
    // "invalid-output" is not in this kind's escalation list, so the router ignores it and the slow-device rule decides.
    const { kernel, adapter } = setup(withStatus(403, "Forbidden"));
    const task = interactive({ kind: "cleanup", escalation: "low-confidence" });
    expect(kernel.plan(task)).toMatchObject({ reason: "device-too-slow" });
    await expect(kernel.run(task)).resolves.toMatchObject({ status: "done", trace: { target: "device", reason: "cloud-failed" } });
    expect(adapter.calls).toHaveLength(2);
  });
});

describe("a cloud call that hangs, or keeps failing, does not hold the learner up (MD-440)", () => {
  const hang = () => new Promise<never>(() => {});
  it("counts a cloud call with no first word in time as failed and answers on the device", async () => {
    const adapter = createFakeAdapter((req) => (req.mode === "ONLY_IN_CLOUD" ? hang() : { text: "device answer", source: "device" }));
    const kernel = createKernel({ adapter, env: () => testEnv(slow), queue: memoryQueue(), limits: { buckets: false, retry: false }, cloudFirstWordLimitMs: 20 });
    const result = await kernel.run(interactive());
    expect(result).toMatchObject({ status: "done", text: "device answer", trace: { target: "device", reason: "cloud-failed", cloudError: "timeout" } });
    expect(adapter.calls).toHaveLength(2);
  });
  it("times a structured answer by the same limit (the adapter streams it, so its first word is as early as any)", async () => {
    const adapter = createFakeAdapter(async (req) => {
      if (req.mode === "ONLY_IN_CLOUD") await new Promise(() => {});
      return { text: "device answer", source: "device" };
    });
    const kernel = createKernel({ adapter, env: () => testEnv(slow), queue: memoryQueue(), limits: { buckets: false, retry: false }, cloudFirstWordLimitMs: 20 });
    expect(await kernel.run(interactive({ schema: { type: "object" } }))).toMatchObject({ text: "device answer", trace: { cloudError: "timeout" } });
  });
  it("does not time a cloud-only kind", async () => {
    const adapter = createFakeAdapter(async () => {
      await new Promise((r) => setTimeout(r, 60));
      return { text: "cloud answer", source: "cloud" };
    });
    const kernel = createKernel({ adapter, env: () => testEnv(slow), queue: memoryQueue(), limits: { buckets: false, retry: false }, cloudFirstWordLimitMs: 20 });
    expect(await kernel.run({ kind: "chat", parts: [{ type: "text", text: "hi" }] })).toMatchObject({ text: "cloud answer" });
  });
  it("retries a busy cloud once with a short wait, then falls back", async () => {
    const waits: number[] = [];
    const adapter = createFakeAdapter((req) => (req.mode === "ONLY_IN_CLOUD" ? withStatus(503, "Service unavailable") : { text: "device answer", source: "device" }));
    const kernel = createKernel({ adapter, env: () => testEnv(slow), queue: memoryQueue(), limits: { buckets: false }, sleep: async (ms) => void waits.push(ms), random: () => 1 });
    const result = await kernel.run(interactive({ onWait: () => {} }));
    expect(result).toMatchObject({ status: "done", text: "device answer", trace: { reason: "cloud-failed", cloudError: "busy" } });
    expect(adapter.calls.filter((c) => c.mode === "ONLY_IN_CLOUD")).toHaveLength(2);
    expect(waits.length).toBe(1);
    expect(waits[0]!).toBeLessThanOrEqual(4000);
  });
  it("keeps the full retry allowance for a task that has no device to fall back to", async () => {
    const adapter = createFakeAdapter(() => withStatus(503, "Service unavailable"));
    const kernel = createKernel({ adapter, env: () => testEnv(slow), queue: memoryQueue(), limits: { buckets: false }, sleep: async () => {}, random: () => 0 });
    await expect(kernel.run({ kind: "chat", parts: [{ type: "text", text: "hi" }] })).rejects.toThrow();
    expect(adapter.calls).toHaveLength(4);
  });
});

it("never retries a cloud timeout", () => {
  expect(isRetryable(new CloudTimeout())).toBe(false);
  expect(classifyCloudError(new CloudTimeout())).toBe("timeout");
});

describe("capping the cloud model's thinking", () => {
  it("passes `thinking` on a cloud run and not on an on-device-only run", async () => {
    const adapter = createFakeAdapter((req) => ({ text: "x", source: req.mode === "ONLY_IN_CLOUD" ? "cloud" : "device" }));
    const cloud = createKernel({ adapter, env: () => testEnv({ deviceSpeed: "slow" }), queue: memoryQueue(), limits: { buckets: false, retry: false } });
    await cloud.run(interactive({ thinking: "low" }));
    expect(adapter.calls.at(-1)).toMatchObject({ mode: "ONLY_IN_CLOUD", thinking: "low" });
    const device = createKernel({ adapter, env: () => testEnv({ deviceSpeed: "fast", online: false }), queue: memoryQueue(), limits: { buckets: false, retry: false } });
    await device.run(interactive({ thinking: "low" }));
    expect(adapter.calls.at(-1)).toMatchObject({ mode: "ONLY_ON_DEVICE" });
    expect(adapter.calls.at(-1)!.thinking).toBeUndefined();
  });
  it("also passes it on a device-first hybrid run, whose SDK fallback goes to the cloud", async () => {
    const adapter = createFakeAdapter(() => ({ text: "x", source: "device" }));
    const kernel = createKernel({ adapter, env: () => testEnv({ deviceSpeed: "fast" }), queue: memoryQueue(), limits: { buckets: false, retry: false } });
    await kernel.run(interactive({ thinking: "low" }));
    expect(adapter.calls.at(-1)).toMatchObject({ mode: "PREFER_ON_DEVICE", thinking: "low" });
  });
});

describe("the trace records the thinking cap", () => {
  it("shows the level and the thought tokens of a cloud run, and not a level the adapter had to drop", async () => {
    const kept = createFakeAdapter(() => ({ text: "x", source: "cloud", thoughtTokens: 321 }));
    const kernel = createKernel({ adapter: kept, env: () => testEnv({ deviceSpeed: "slow" }), queue: memoryQueue(), limits: { buckets: false, retry: false } });
    expect(await kernel.run(interactive({ thinking: "low" }))).toMatchObject({ trace: { thinking: "low", thoughtTokens: 321 } });
    const dropped = createFakeAdapter(() => ({ text: "x", source: "cloud", thinkingDropped: true }));
    const k2 = createKernel({ adapter: dropped, env: () => testEnv({ deviceSpeed: "slow" }), queue: memoryQueue(), limits: { buckets: false, retry: false } });
    const r = await k2.run(interactive({ thinking: "low" }));
    if (r.status !== "done") throw new Error("done");
    expect(r.trace.thinking).toBeUndefined();
  });
});

describe("a device-first course draft is not left waiting on a stuck device", () => {
  const task = { kind: "syllabus.parse" as const, parts: [{ type: "text" as const, text: "text" }], schema: { type: "object" } };
  it("no first word on the device moves it to the cloud", async () => {
    const adapter = createFakeAdapter((req) => (req.mode === "ONLY_IN_CLOUD" ? { text: "cloud answer", source: "cloud" } : new Promise<never>(() => {})));
    const kernel = createKernel({ adapter, env: () => testEnv({ deviceSpeed: "fast" }), queue: memoryQueue(), limits: { buckets: false, retry: false }, firstWordLimitMs: 20 });
    const result = await kernel.run(task);
    expect(result).toMatchObject({ status: "done", text: "cloud answer", trace: { target: "cloud", plannedTarget: "device", reason: "escalated-no-first-word" } });
  });
  it("a device-only workspace keeps waiting on the device: nothing is sent to the cloud", async () => {
    const adapter = createFakeAdapter((req) => (req.mode === "ONLY_IN_CLOUD" ? { text: "cloud answer", source: "cloud" } : new Promise<never>(() => {})));
    const kernel = createKernel({ adapter, env: () => testEnv({ deviceSpeed: "fast", policyDeviceOnly: true }), queue: memoryQueue(), limits: { buckets: false, retry: false }, firstWordLimitMs: 20 });
    const run = kernel.run(task);
    const outcome = await Promise.race([run.then(() => "answered", () => "failed"), new Promise((r) => setTimeout(() => r("still waiting"), 200))]);
    expect(outcome).not.toBe("answered");
    expect(adapter.calls.filter((c) => c.mode === "ONLY_IN_CLOUD")).toHaveLength(0);
  });
  it("the optional source digest still never moves for a missing first word", () => {
    const kernel = createKernel({ adapter: createFakeAdapter(() => ({ text: "x", source: "device" })), env: () => testEnv({ deviceSpeed: "fast" }), queue: memoryQueue(), limits: { buckets: false, retry: false } });
    expect(kernel.canEscalate({ kind: "source.digest", parts: [] }, "no-first-word")).toMatchObject({ escalate: false });
  });
});
