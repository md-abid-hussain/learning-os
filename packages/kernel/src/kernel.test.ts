import { describe, expect, it } from "vitest";
import {
  FIRST_TOKEN_TARGET_MS,
  KernelError,
  classifyDeviceSpeed,
  ON_DEVICE_INPUT_BUDGET,
  ON_DEVICE_TOKEN_LIMIT,
  createKernel,
  estimateTokens,
  route,
  type Decision,
  type Env,
  type GenerateRequest,
  type InferenceMode,
  type ModelAdapter,
  type TaskSpec,
} from "./index";

const env = (over: Partial<Env> = {}): Env => ({
  platform: "web",
  online: true,
  device: "ready",
  deviceSpeed: "fast",
  policyDeviceOnly: false,
  cloudBudgetExhausted: false,
  ...over,
});
const task = (over: Partial<TaskSpec> = {}): TaskSpec => ({ kind: "explain", inputTokensEst: 500, ...over });
const big = ON_DEVICE_INPUT_BUDGET.web + 1;

type Expected = Partial<Extract<Decision, { action: "run" }>> | { action: "queue" } | { action: "reject"; code: string };

const cases: [string, Partial<TaskSpec>, Partial<Env>, Expected][] = [
  // Rule 1: cloud-only capabilities
  ["tools go to the cloud tools model", { needs: ["tools.search"] }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudTools" }],
  ["chat goes to the smart cloud model", { needs: ["chat"] }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudSmart" }],
  ["function calling goes to the cloud tools model", { needs: ["tools.functions"] }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudTools" }],
  ["a PDF goes to the smart cloud model", { needs: ["pdf"] }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudSmart" }],
  ["audio goes to the smart cloud model", { needs: ["audio"] }, { device: "unavailable" }, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudSmart" }],
  ["a language the device does not answer in goes to the cloud even with a ready model", { needs: ["non-english"] }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudSmart", reason: "needs-cloud-capability" }],
  ["a learner who chose the cloud gets the cloud even with a ready model", { needs: ["learner-chose-cloud"] }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudSmart" }],
  ["a learner's cloud choice waits in the queue when offline", { needs: ["learner-chose-cloud"] }, { online: false }, { action: "queue" }],
  ["a learner's cloud choice is refused in a device-only workspace", { needs: ["learner-chose-cloud"] }, { policyDeviceOnly: true }, { action: "reject", code: "NEEDS_CLOUD_BUT_DEVICE_ONLY" }],
  ["the deep need picks the deep model", { needs: ["deep"] }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudDeep" }],
  ["the fast tier replaces the smart model", { needs: ["long-output"], cloudTier: "fast" }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudFast" }],
  ["the fast tier replaces the deep model", { needs: ["deep"], cloudTier: "fast" }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudFast" }],
  ["the fast tier serves a plain Google Search", { needs: ["tools.search"], cloudTier: "fast" }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudFast" }],
  ["the fast tier serves a URL context read", { needs: ["url-context"], cloudTier: "fast" }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudFast" }],
  ["the fast tier never replaces the tools model for function calling", { needs: ["tools.functions"], cloudTier: "fast" }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudTools" }],
  ["the fast tier never replaces the tools model for code execution", { needs: ["tools.code", "tools.search"], cloudTier: "fast" }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudTools" }],
  ["the fast tier never replaces speech", { needs: ["speech"], cloudTier: "fast" }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "tts" }],
  ["the fast tier does not replace a deep tools run", { needs: ["tools.code", "deep"], cloudTier: "fast" }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudDeep" }],
  ["the deep need wins over tools", { needs: ["tools.code", "deep"] }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "cloudDeep" }],
  ["deep work queues while offline", { needs: ["deep"] }, { online: false }, { action: "queue" }],
  ["deep work under a device-only policy is a contradiction", { needs: ["deep"] }, { policyDeviceOnly: true }, { action: "reject", code: "NEEDS_CLOUD_BUT_DEVICE_ONLY" }],
  ["function calls never run on the device even with a ready model", { needs: ["tools.functions"] }, { device: "ready", deviceSpeed: "fast" }, { action: "run", target: "cloud" }],
  ["cloud-only work queues while offline", { needs: ["pdf"] }, { online: false }, { action: "queue" }],
  ["cloud-only work that must not queue is rejected offline", { needs: ["pdf"], queueIfOffline: false }, { online: false }, { action: "reject", code: "OFFLINE" }],
  ["cloud-only work is refused over the limit", { needs: ["tools.code"] }, { cloudBudgetExhausted: true }, { action: "reject", code: "CLOUD_LIMIT_REACHED" }],
  ["cloud-only work under a device-only policy is a contradiction", { needs: ["chat"] }, { policyDeviceOnly: true }, { action: "reject", code: "NEEDS_CLOUD_BUT_DEVICE_ONLY" }],
  // Rule 2: device-only
  ["device-only runs only on the device", { privacy: "device-only" }, {}, { action: "run", target: "device", mode: "ONLY_ON_DEVICE" }],
  ["workspace policy forces the device", {}, { policyDeviceOnly: true }, { action: "run", target: "device", mode: "ONLY_ON_DEVICE", reason: "policy-device-only" }],
  ["device-only with no local model is rejected", { privacy: "device-only" }, { device: "unavailable" }, { action: "reject", code: "NEEDS_LOCAL_MODEL" }],
  ["device-only and too large is rejected", { privacy: "device-only", inputTokensEst: big }, {}, { action: "reject", code: "TOO_LARGE_FOR_DEVICE" }],
  ["device-only, too large but chunkable runs in chunks", { privacy: "device-only", inputTokensEst: big, chunkable: true }, {}, { action: "run", target: "device", mode: "ONLY_ON_DEVICE", chunked: true }],
  // Rule 3: too large
  ["large chunkable input is chunked on the device", { inputTokensEst: big, chunkable: true }, {}, { action: "run", target: "device", mode: "PREFER_ON_DEVICE", chunked: true }],
  ["large chunkable input offline stays on the device", { inputTokensEst: big, chunkable: true }, { online: false }, { action: "run", target: "device", mode: "ONLY_ON_DEVICE", chunked: true }],
  ["large input goes to the cloud", { inputTokensEst: big }, {}, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", reason: "too-large-for-device" }],
  ["large input queues offline", { inputTokensEst: big }, { online: false }, { action: "queue" }],
  ["large input is refused over the limit", { inputTokensEst: big }, { cloudBudgetExhausted: true }, { action: "reject", code: "CLOUD_LIMIT_REACHED" }],
  // Rule 4: offline
  ["offline with a local model runs on the device", {}, { online: false }, { action: "run", target: "device", mode: "ONLY_ON_DEVICE", reason: "offline" }],
  ["offline without a local model queues", {}, { online: false, device: "unavailable" }, { action: "queue" }],
  // Rule 5: cloud limit reached
  ["over the limit, the device keeps tutoring", {}, { cloudBudgetExhausted: true }, { action: "run", target: "device", mode: "ONLY_ON_DEVICE", reason: "cloud-limit-reached" }],
  ["over the limit with no local model is refused", {}, { cloudBudgetExhausted: true, device: "unavailable" }, { action: "reject", code: "CLOUD_LIMIT_REACHED" }],
  // Rule 6: local model ready
  ["a ready device is preferred", {}, {}, { action: "run", target: "device", mode: "PREFER_ON_DEVICE", reason: "local-model-ready" }],
  ["a slow device sends interactive work to the cloud", {}, { deviceSpeed: "slow" }, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", reason: "device-too-slow" }],
  ["a slow device still does background work itself", { urgency: "background" }, { deviceSpeed: "slow" }, { action: "run", target: "device", mode: "PREFER_ON_DEVICE" }],
  // Rule 7: no local model
  ["while the model downloads, the cloud is preferred", {}, { device: "downloading" }, { action: "run", target: "cloud", mode: "PREFER_IN_CLOUD", reason: "local-model-not-ready" }],
  ["with no local model, only the cloud is used", {}, { device: "unavailable" }, { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", reason: "no-local-model" }],
  // Platform budgets
  ["android has a smaller budget", { inputTokensEst: ON_DEVICE_INPUT_BUDGET.android + 1 }, { platform: "android" }, { action: "run", target: "cloud" }],
];

describe("route", () => {
  it.each(cases)("%s", (_name, t, e, expected) => {
    expect(route(task(t), env(e))).toMatchObject(expected);
  });

  it("uses all four inference modes across the rule table", () => {
    const modes = new Set<InferenceMode>();
    for (const [, t, e] of cases) {
      const d = route(task(t), env(e));
      if (d.action === "run") modes.add(d.mode);
    }
    expect([...modes].sort()).toEqual(["ONLY_IN_CLOUD", "ONLY_ON_DEVICE", "PREFER_IN_CLOUD", "PREFER_ON_DEVICE"]);
  });

  it("keeps the budget below the documented on-device limits", () => {
    expect(ON_DEVICE_INPUT_BUDGET.web).toBeLessThan(ON_DEVICE_TOKEN_LIMIT.web);
    expect(ON_DEVICE_INPUT_BUDGET.android).toBeLessThan(ON_DEVICE_TOKEN_LIMIT.android);
  });
});

describe("classifyDeviceSpeed", () => {
  it("targets a first word within 3 s and treats anything over 5 s as slow", () => {
    expect(FIRST_TOKEN_TARGET_MS).toBe(3000);
    expect(classifyDeviceSpeed(2900)).toBe("fast");
    expect(classifyDeviceSpeed(5000)).toBe("fast");
    expect(classifyDeviceSpeed(5001)).toBe("slow");
  });
});

describe("estimateTokens", () => {
  it("counts about four characters per token and a flat cost per image", () => {
    expect(estimateTokens([{ type: "text", text: "a".repeat(400) }])).toBe(100);
    expect(estimateTokens([{ type: "image", mimeType: "image/png", base64: "x" }])).toBe(300);
  });
});

function fakeAdapter(source: "device" | "cloud" = "device") {
  const calls: GenerateRequest[] = [];
  const adapter: ModelAdapter = {
    async generate(req, onChunk) {
      calls.push(req);
      onChunk?.("Hello");
      onChunk?.(" world");
      return { text: "Hello world", source };
    },
  };
  return { adapter, calls };
}

describe("kernel", () => {
  const parts = [{ type: "text" as const, text: "Explain osmosis." }];

  it("asks for the most predictable sampling by default, on every kind of task, and lets a task ask for balanced", async () => {
    const { adapter, calls } = fakeAdapter("device");
    const kernel = createKernel({ adapter, env: () => env() });
    for (const kind of ["grade", "hint", "classify", "cleanup", "quiz", "explain", "pack.section"] as const) await kernel.run({ kind, parts });
    await kernel.run({ kind: "explain", parts, sampling: "balanced" });
    expect(calls.slice(0, -1).every((c) => c.sampling === "most-predictable")).toBe(true);
    expect(calls.at(-1)?.sampling).toBe("balanced");
  });

  it("runs on the device and records a trace", async () => {
    const { adapter, calls } = fakeAdapter("device");
    const traces: unknown[] = [];
    let clock = 1000;
    const kernel = createKernel({ adapter, env: () => env(), onTrace: (t) => traces.push(t), now: () => (clock += 50), newId: () => "t1" });
    const chunks: string[] = [];
    const result = await kernel.run({ kind: "explain", parts }, (c) => chunks.push(c));
    expect(result.status).toBe("done");
    expect(calls[0]).toMatchObject({ mode: "PREFER_ON_DEVICE", modelClass: "device" });
    expect(chunks.join("")).toBe("Hello world");
    if (result.status === "done") {
      expect(result.trace).toMatchObject({ target: "device", plannedTarget: "device", fellBack: false, reason: "local-model-ready" });
      expect(result.trace.firstChunkMs).toBeGreaterThan(0);
    }
    expect(traces).toHaveLength(1);
  });

  it("marks a fallback when the SDK ran somewhere else", async () => {
    const { adapter } = fakeAdapter("cloud");
    const kernel = createKernel({ adapter, env: () => env() });
    const result = await kernel.run({ kind: "explain", parts });
    expect(result.status === "done" && result.trace.fellBack).toBe(true);
  });

  it("queues cloud work while offline and drains it when back online", async () => {
    const { adapter, calls } = fakeAdapter("cloud");
    let online = false;
    const kernel = createKernel({ adapter, env: () => env({ online }) });
    const queued = await kernel.run({ kind: "research", parts, needs: ["tools.search"] });
    expect(queued.status).toBe("queued");
    expect(await kernel.queued()).toBe(1);
    expect(await kernel.drain()).toBe(0); // still offline
    online = true;
    expect(await kernel.drain()).toBe(1);
    expect(await kernel.queued()).toBe(0);
    expect(calls[0]).toMatchObject({ mode: "ONLY_IN_CLOUD", modelClass: "cloudTools" });
  });

  it("throws a typed error when a task cannot run", async () => {
    const { adapter } = fakeAdapter();
    const kernel = createKernel({ adapter, env: () => env({ device: "unavailable" }) });
    await expect(kernel.run({ kind: "grade", parts, privacy: "device-only" })).rejects.toMatchObject({
      name: "KernelError",
      code: "NEEDS_LOCAL_MODEL",
    });
    expect(new KernelError("OFFLINE", { action: "queue", reason: "offline" })).toBeInstanceOf(Error);
  });
});

describe("a job that waited for a connection", () => {
  it("is reported to onJobDone when it runs after the reconnect", async () => {
    let online = false;
    const done: { id: string; text: string }[] = [];
    const adapter: ModelAdapter = { generate: async () => ({ text: "worked", source: "cloud" }) };
    const kernel = createKernel({ adapter, env: () => env({ online }), limits: { buckets: false, retry: false }, onJobDone: (job, result) => done.push({ id: job.id, text: result.text }) });
    const queued = await kernel.run({ kind: "solve", parts: [{ type: "text", text: "q" }] });
    expect(queued.status).toBe("queued");
    expect(done).toEqual([]);
    online = true;
    expect(await kernel.drain()).toBe(1);
    expect(done).toEqual([{ id: queued.status === "queued" ? queued.jobId : "", text: "worked" }]);
  });
});
