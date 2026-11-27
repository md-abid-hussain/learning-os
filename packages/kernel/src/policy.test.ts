import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  FIRST_TOKEN_TARGET_MS,
  ON_DEVICE_INPUT_BUDGET,
  SLOW_DEVICE_FIRST_TOKEN_MS,
  TASK_PROFILES,
  classifyDeviceSpeed,
  createKernel,
  escalationDecision,
  memoryQueue,
  route,
  runStructured,
  type Env,
  type EscalationReason,
  type GenerateRequest,
  type ModelAdapter,
  type TaskKind,
  type TaskSpec,
} from "./index";
import { testEnv } from "./testing";

const kinds = Object.keys(TASK_PROFILES) as TaskKind[];
const deviceKinds = kinds.filter((k) => TASK_PROFILES[k].start === "device");
const cloudKinds = kinds.filter((k) => TASK_PROFILES[k].start === "cloud");
const reasons: EscalationReason[] = ["invalid-output", "low-confidence", "no-first-word"];
const small = (kind: TaskKind, over: Partial<TaskSpec> = {}): TaskSpec => ({ kind, inputTokensEst: 300, ...over });

describe("the policy table", () => {
  it("has a profile for every kind, keyed by that kind", () => {
    for (const kind of kinds) expect(TASK_PROFILES[kind].kind).toBe(kind);
    expect(kinds).toContain("pack.quick");
  });

  it("starts reading handwriting on the device and lets it move to the cloud when unsure, unreadable or invalid, but never offline", () => {
    expect(TASK_PROFILES["source.read"]).toMatchObject({ start: "device", staysOnDevice: false, label: "Reading a source" });
    expect(escalationDecision(small("source.read"), testEnv(), "low-confidence")).toMatchObject({ escalate: true });
    expect(TASK_PROFILES["grade.ink"]).toMatchObject({ start: "device", staysOnDevice: false });
    expect(TASK_PROFILES["grade.ink"].escalatesOn).toEqual(expect.arrayContaining(["invalid-output", "low-confidence", "no-first-word"]));
    expect(escalationDecision(small("grade.ink"), testEnv(), "low-confidence")).toMatchObject({ escalate: true });
    expect(escalationDecision(small("grade.ink"), testEnv({ online: false }), "low-confidence")).toEqual({ escalate: false, why: "offline" });
  });

  it("sends transcription to the cloud only, queues it offline, and checks teach-back on the device with the grade's escalation", () => {
    expect(TASK_PROFILES.transcribe).toMatchObject({ start: "cloud", escalatesOn: [] });
    expect(TASK_PROFILES.teachback).toMatchObject({ start: "device", staysOnDevice: false });
    expect(TASK_PROFILES.teachback.escalatesOn).toEqual(expect.arrayContaining(["invalid-output", "low-confidence", "no-first-word"]));
    expect(route(small("transcribe"), testEnv({ device: "ready" }))).toMatchObject({ action: "run", target: "cloud", mode: "ONLY_IN_CLOUD" });
    expect(route(small("transcribe"), testEnv({ online: false }))).toMatchObject({ action: "queue" });
    expect(route(small("transcribe"), testEnv({ policyDeviceOnly: true }))).toMatchObject({ action: "reject", code: "NEEDS_CLOUD_BUT_DEVICE_ONLY" });
    expect(route(small("transcribe"), testEnv({ cloudBudgetExhausted: true }))).toMatchObject({ action: "reject", code: "CLOUD_LIMIT_REACHED" });
    // Live dictation goes the same way: the cloud only, refused where input must stay on the device.
    expect(route(small("live.transcribe"), testEnv({ device: "ready" }))).toMatchObject({ action: "run", target: "cloud", mode: "ONLY_IN_CLOUD" });
    expect(route(small("live.transcribe"), testEnv({ policyDeviceOnly: true }))).toMatchObject({ action: "reject", code: "NEEDS_CLOUD_BUT_DEVICE_ONLY" });
    expect(route(small("teachback"), testEnv())).toMatchObject({ action: "run", target: "device" });
    expect(escalationDecision(small("teachback"), testEnv(), "low-confidence")).toMatchObject({ escalate: true });
    expect(escalationDecision(small("teachback"), testEnv({ online: false }), "low-confidence")).toEqual({ escalate: false, why: "offline" });
  });

  it("keeps the device inside its budget, asks for predictable sampling everywhere, and never moves device-only or cloud work", () => {
    for (const kind of deviceKinds) {
      const profile = TASK_PROFILES[kind];
      expect(profile.deviceInputTokens).toBeLessThanOrEqual(ON_DEVICE_INPUT_BUDGET.web);
      expect(profile.deviceOutputTokens).toBeGreaterThan(0);
    }
    for (const kind of kinds) expect(TASK_PROFILES[kind].sampling).toBe("most-predictable");
    for (const kind of cloudKinds) expect(TASK_PROFILES[kind].escalatesOn).toEqual([]);
    expect(TASK_PROFILES["pack.quick"].escalatesOn).toEqual([]);
  });

  it("starts the short single-turn work on the device and the long-document and tool work in the cloud", () => {
    for (const kind of ["explain", "hint", "grade", "quiz", "plan", "classify", "cleanup", "pack.quick"] as const) expect(TASK_PROFILES[kind].start).toBe("device");
    for (const kind of ["solve", "chat", "research", "agent", "pack.outline", "pack.section", "pack.diagram", "pack.verify"] as const) expect(TASK_PROFILES[kind].start).toBe("cloud");
  });
});

describe("routing, every profile in every situation", () => {
  const envs: [string, Partial<Env>][] = [
    ["online, model ready", {}],
    ["offline, model ready", { online: false }],
    ["online, no model", { device: "unavailable" }],
    ["online, model downloading", { device: "downloading" }],
    ["offline, no model", { online: false, device: "unavailable" }],
    ["device-only policy, model ready", { policyDeviceOnly: true }],
    ["device-only policy, no model", { policyDeviceOnly: true, device: "unavailable" }],
    ["cloud allowance used up, model ready", { cloudBudgetExhausted: true }],
  ];

  const expectedForDevice: Record<string, object> = {
    "online, model ready": { action: "run", target: "device", mode: "PREFER_ON_DEVICE", reason: "local-model-ready" },
    "offline, model ready": { action: "run", target: "device", mode: "ONLY_ON_DEVICE", reason: "offline" },
    "online, no model": { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", reason: "no-local-model" },
    "online, model downloading": { action: "run", target: "cloud", mode: "PREFER_IN_CLOUD", reason: "local-model-not-ready" },
    "offline, no model": { action: "queue", reason: "offline" },
    "device-only policy, model ready": { action: "run", target: "device", mode: "ONLY_ON_DEVICE", reason: "policy-device-only" },
    "device-only policy, no model": { action: "reject", code: "NEEDS_LOCAL_MODEL" },
    "cloud allowance used up, model ready": { action: "run", target: "device", mode: "ONLY_ON_DEVICE", reason: "cloud-limit-reached" },
  };
  const expectedForCloud: Record<string, object> = {
    "online, model ready": { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", reason: "needs-cloud-capability" },
    "offline, model ready": { action: "queue", reason: "offline" },
    "online, no model": { action: "run", target: "cloud", reason: "needs-cloud-capability" },
    "online, model downloading": { action: "run", target: "cloud", reason: "needs-cloud-capability" },
    "offline, no model": { action: "queue", reason: "offline" },
    "device-only policy, model ready": { action: "reject", code: "NEEDS_CLOUD_BUT_DEVICE_ONLY" },
    "device-only policy, no model": { action: "reject", code: "NEEDS_CLOUD_BUT_DEVICE_ONLY" },
    "cloud allowance used up, model ready": { action: "reject", code: "CLOUD_LIMIT_REACHED" },
  };

  for (const kind of deviceKinds) {
    it.each(envs)(`${kind}: %s`, (name, over) => {
      expect(route(small(kind), testEnv(over))).toMatchObject(expectedForDevice[name]!);
    });
  }
  for (const kind of cloudKinds) {
    it.each(envs)(`${kind} (cloud by policy): %s`, (name, over) => {
      expect(route(small(kind), testEnv(over))).toMatchObject(expectedForCloud[name]!);
    });
  }

  it("a screen's own settings are not needed: only the kind and the content", () => {
    // No urgency, chunkable, needs or limits given: the profile supplies them.
    expect(route({ kind: "hint", inputTokensEst: 200 }, testEnv())).toMatchObject({ target: "device" });
  });

  it("sends input over a kind's own ceiling to the cloud even when it is under the platform budget", () => {
    const over = TASK_PROFILES.classify.deviceInputTokens + 1;
    expect(over).toBeLessThan(ON_DEVICE_INPUT_BUDGET.web);
    expect(route({ kind: "classify", inputTokensEst: over }, testEnv())).toMatchObject({ target: "cloud", reason: "too-large-for-device" });
    expect(route({ kind: "classify", inputTokensEst: over }, testEnv({ online: false }))).toEqual({ action: "queue", reason: "offline" });
  });

  it("splits input that is too large for a chunkable kind instead of leaving the device, and rejects it under device-only when not chunkable", () => {
    const big = ON_DEVICE_INPUT_BUDGET.web + 1;
    expect(route({ kind: "cleanup", inputTokensEst: big }, testEnv())).toMatchObject({ target: "device", reason: "chunked-for-device", chunked: true });
    expect(route({ kind: "hint", inputTokensEst: big }, testEnv())).toMatchObject({ target: "cloud", reason: "too-large-for-device" });
    expect(route({ kind: "hint", inputTokensEst: big, privacy: "device-only" }, testEnv())).toMatchObject({ action: "reject", code: "TOO_LARGE_FOR_DEVICE" });
  });
});

describe("escalation: when a device task may move to the cloud", () => {
  const worlds: [string, Partial<Env>, Partial<Pick<TaskSpec, "privacy">>, "ok" | "offline" | "device-only" | "cloud-limit"][] = [
    ["online", {}, {}, "ok"],
    ["offline", { online: false }, {}, "offline"],
    ["device-only task", {}, { privacy: "device-only" }, "device-only"],
    ["device-only policy", { policyDeviceOnly: true }, {}, "device-only"],
    ["cloud allowance used up", { cloudBudgetExhausted: true }, {}, "cloud-limit"],
  ];

  for (const kind of kinds) {
    for (const reason of reasons) {
      it.each(worlds)(`${kind} / ${reason} / %s`, (_name, env, task, outcome) => {
        const result = escalationDecision({ kind, ...task }, testEnv(env), reason);
        const listed = TASK_PROFILES[kind].escalatesOn.includes(reason);
        if (outcome !== "ok") return expect(result).toEqual({ escalate: false, why: outcome });
        if (!listed) return expect(result).toEqual({ escalate: false, why: "not-for-this-kind" });
        expect(result).toMatchObject({ escalate: true, decision: { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", reason: `escalated-${reason}` } });
      });
    }
  }

  it("a grade may move for low confidence; a hint may not", () => {
    expect(escalationDecision({ kind: "grade" }, testEnv(), "low-confidence").escalate).toBe(true);
    expect(escalationDecision({ kind: "hint" }, testEnv(), "low-confidence")).toEqual({ escalate: false, why: "not-for-this-kind" });
  });

  it("an escalated task routes to the cloud when allowed and as usual (on the device) when not", () => {
    expect(route(small("grade", { escalation: "low-confidence" }), testEnv())).toMatchObject({ target: "cloud", reason: "escalated-low-confidence" });
    expect(route(small("grade", { escalation: "low-confidence" }), testEnv({ online: false }))).toMatchObject({ target: "device", reason: "offline" });
    expect(route(small("grade", { escalation: "low-confidence", privacy: "device-only" }), testEnv())).toMatchObject({ target: "device", reason: "policy-device-only" });
  });
});

// --- through the Kernel -------------------------------------------------------------------------

interface World {
  calls: GenerateRequest[];
  adapter: ModelAdapter;
}

/** A model that answers per call, takes `delayMs` on the device (and gives up when aborted), and says where it ran. */
function world(replies: (string | "never")[], delayMs = 0): World {
  const calls: GenerateRequest[] = [];
  const adapter: ModelAdapter = {
    async generate(req, onChunk) {
      const reply = replies[Math.min(calls.length, replies.length - 1)]!;
      calls.push(req);
      const onDevice = req.mode === "PREFER_ON_DEVICE" || req.mode === "ONLY_ON_DEVICE";
      if (onDevice && (reply === "never" || delayMs > 0)) {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, reply === "never" ? 5_000 : delayMs);
          req.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      const text = reply === "never" ? "late" : reply;
      onChunk?.(text);
      return { text, source: onDevice ? "device" : "cloud" };
    },
  };
  return { calls, adapter };
}

const schema = z.object({ ok: z.boolean() });
const good = JSON.stringify({ ok: true });
const gradeTask = (over = {}) => ({ kind: "grade" as const, parts: [{ type: "text" as const, text: "mark this" }], schema: {}, ...over });

describe("escalation through the Kernel", () => {
  const kernelFor = (w: World, env: Partial<Env> = {}, extra = {}) => createKernel({ adapter: w.adapter, env: () => testEnv(env), limits: { buckets: false, retry: false }, ...extra });

  it("moves a structured answer that is still invalid after the repair to the cloud, with the reason in the trace", async () => {
    const w = world(["nope", "still nope", good]);
    const result = await runStructured(kernelFor(w), gradeTask(), schema);
    expect(result.status).toBe("done");
    if (result.status !== "done") return;
    expect(w.calls.map((c) => c.mode)).toEqual(["PREFER_ON_DEVICE", "PREFER_ON_DEVICE", "ONLY_IN_CLOUD"]);
    expect(result.runs.at(-1)!.trace).toMatchObject({ target: "cloud", reason: "escalated-invalid-output" });
  });

  it("does not move it offline, in a device-only task, in a device-only workspace or with the cloud allowance used up", async () => {
    for (const [env, task] of [
      [{ online: false }, {}],
      [{}, { privacy: "device-only" }],
      [{ policyDeviceOnly: true }, {}],
      [{ cloudBudgetExhausted: true }, {}],
    ] as const) {
      const w = world(["nope", "still nope", good]);
      await expect(runStructured(kernelFor(w, env), gradeTask(task), schema)).rejects.toMatchObject({ name: "StructuredOutputError", attempts: 2 });
      expect(w.calls).toHaveLength(2);
    }
  });

  it("does not move a kind that is not allowed to, such as the quick-pack steps", async () => {
    const w = world(["nope", "still nope", good]);
    await expect(runStructured(kernelFor(w), { ...gradeTask(), kind: "pack.quick" }, schema)).rejects.toMatchObject({ attempts: 2 });
    expect(w.calls).toHaveLength(2);
  });

  it("gives up with a typed error when the cloud's answer is unusable too", async () => {
    const w = world(["nope", "still nope", "cloud nope"]);
    await expect(runStructured(kernelFor(w), gradeTask(), schema)).rejects.toMatchObject({ attempts: 3 });
  });

  it("moves a device run with no first word in time to the cloud, and shows the device as planned", async () => {
    const w = world(["never", good]);
    const traces: unknown[] = [];
    const kernel = kernelFor(w, {}, { firstWordLimitMs: 20, onTrace: (t: unknown) => traces.push(t) });
    const result = await kernel.run({ kind: "explain", parts: [{ type: "text", text: "explain" }] });
    expect(result.status === "done" && result.trace).toMatchObject({ target: "cloud", plannedTarget: "device", fellBack: true, reason: "escalated-no-first-word" });
    expect(w.calls).toHaveLength(2);
    expect(traces).toHaveLength(1); // the device attempt that gave up is not a finished run
  });

  it("does not move a slow device run that is not allowed to leave (offline, device-only), and does not move one that started in time", async () => {
    for (const [env, task] of [
      [{ online: false }, {}],
      [{}, { privacy: "device-only" as const }],
      [{ policyDeviceOnly: true }, {}],
    ] as const) {
      const w = world([good], 60);
      const result = await kernelFor(w, env, { firstWordLimitMs: 20 }).run({ kind: "explain", parts: [{ type: "text", text: "x" }], ...task });
      expect(result.status === "done" && result.trace.target).toBe("device");
      expect(w.calls).toHaveLength(1);
    }
    const quick = world([good]);
    const r = await kernelFor(quick, {}, { firstWordLimitMs: 200 }).run({ kind: "explain", parts: [{ type: "text", text: "x" }] });
    expect(r.status === "done" && r.trace).toMatchObject({ target: "device", reason: "local-model-ready" });
    expect(quick.calls).toHaveLength(1);
  });

  it("never shows text from a device attempt it gave up on, even if the SDK keeps streaming after the abort", async () => {
    const chunks: string[] = [];
    let calls = 0;
    const adapter: ModelAdapter = {
      async generate(req, onChunk) {
        calls += 1;
        if (req.mode === "ONLY_IN_CLOUD") {
          onChunk?.("cloud answer");
          return { text: "cloud answer", source: "cloud" };
        }
        // A device attempt that ignores the abort and writes late.
        await new Promise((r) => setTimeout(r, 60));
        onChunk?.("stale device text");
        return { text: "stale device text", source: "device" };
      },
    };
    const kernel = createKernel({ adapter, env: () => testEnv(), limits: { buckets: false, retry: false }, firstWordLimitMs: 20 });
    const result = await kernel.run({ kind: "explain", parts: [{ type: "text", text: "x" }] }, (c) => chunks.push(c));
    await new Promise((r) => setTimeout(r, 80));
    expect(result.status === "done" && result.trace.reason).toBe("escalated-no-first-word");
    expect(chunks.join("")).toBe("cloud answer");
    expect(calls).toBe(2);
  });

  it("gives a structured task longer than a streamed one before calling it stuck", async () => {
    const w = world([good], 50);
    const kernel = createKernel({ adapter: w.adapter, env: () => testEnv(), limits: { buckets: false, retry: false }, firstWordLimitMs: 20 });
    const result = await kernel.run({ kind: "grade", parts: [{ type: "text", text: "x" }], schema: {} });
    expect(result.status === "done" && result.trace.target).toBe("device");
    expect(w.calls).toHaveLength(1);
  });

  it("stops watching when the person stops the task", async () => {
    const w = world(["never"]);
    const controller = new AbortController();
    const running = kernelFor(w, {}, { firstWordLimitMs: 500 }).run({ kind: "explain", parts: [{ type: "text", text: "x" }], signal: controller.signal });
    setTimeout(() => controller.abort(), 10);
    await expect(running).rejects.toThrow();
    expect(w.calls).toHaveLength(1);
  });
});

describe("de-escalation: back to the device as soon as it is ready", () => {
  it("a task that went to the cloud while the model downloaded runs on the device the moment it is ready, with no reload", async () => {
    let env = testEnv({ device: "downloading" });
    const w = world([good]);
    const kernel = createKernel({ adapter: w.adapter, env: () => env, limits: { buckets: false, retry: false } });
    const task = { kind: "hint" as const, parts: [{ type: "text" as const, text: "hint please" }] };
    expect(kernel.plan(task)).toMatchObject({ target: "cloud", reason: "local-model-not-ready" });
    env = { ...env, device: "ready" };
    expect(kernel.plan(task)).toMatchObject({ target: "device", reason: "local-model-ready" });
    const result = await kernel.run(task);
    expect(result.status === "done" && result.trace.target).toBe("device");
  });

  it("work queued offline with no model runs on the device once it is ready, not in the cloud", async () => {
    let env = testEnv({ online: false, device: "unavailable" });
    const w = world([good]);
    const kernel = createKernel({ adapter: w.adapter, env: () => env, queue: memoryQueue(), limits: { buckets: false, retry: false } });
    const queued = await kernel.run({ kind: "explain", parts: [{ type: "text", text: "later" }] });
    expect(queued.status).toBe("queued");
    env = { ...env, online: true, device: "ready" };
    expect(await kernel.drain()).toBe(1);
    expect(w.calls[0]!.modelClass).toBe("device");
  });
});

describe("defaults come from the profile", () => {
  it("asks for the kind's sampling and caps the device's output at the kind's ceiling, but leaves cloud runs alone", async () => {
    const w = world([good]);
    const kernel = createKernel({ adapter: w.adapter, env: () => testEnv(), limits: { buckets: false, retry: false } });
    await kernel.run({ kind: "hint", parts: [{ type: "text", text: "x" }], maxOutputTokens: 9_999 });
    await kernel.run({ kind: "hint", parts: [{ type: "text", text: "x" }] });
    await kernel.run({ kind: "solve", parts: [{ type: "text", text: "x" }], maxOutputTokens: 9_999 });
    expect(w.calls.map((c) => c.maxOutputTokens)).toEqual([TASK_PROFILES.hint.deviceOutputTokens, TASK_PROFILES.hint.deviceOutputTokens, 9_999]);
    expect(w.calls.every((c) => c.sampling === "most-predictable")).toBe(true);
  });

  it("records what a cloud run needed, so it can be worded as 'needed a PDF'", async () => {
    const w = world([good]);
    const kernel = createKernel({ adapter: w.adapter, env: () => testEnv(), limits: { buckets: false, retry: false } });
    const result = await kernel.run({ kind: "pack.outline", parts: [{ type: "file", mimeType: "application/pdf", base64: "AAAA" }] });
    expect(result.status === "done" && result.trace).toMatchObject({ target: "cloud", reason: "needs-cloud-capability", needs: expect.arrayContaining(["pdf", "cloud-first"]) });
  });
});

describe("the device's speed classes", () => {
  it("calls a warm first word of 3.8 s (the floor through the SDK on a GPU PC) a normal device, and leaves the thresholds alone", () => {
    expect(classifyDeviceSpeed(3_800)).toBe("fast");
    expect(classifyDeviceSpeed(SLOW_DEVICE_FIRST_TOKEN_MS + 1)).toBe("slow");
    expect(FIRST_TOKEN_TARGET_MS).toBe(3_000);
    expect(SLOW_DEVICE_FIRST_TOKEN_MS).toBe(5_000);
  });
});
