import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  CLOUD_WHOLE_SCOPE_MAX_TOKENS,
  REBUILD_TASK_KINDS,
  TASK_PROFILES,
  TUTOR_DEVICE_BUDGET,
  createKernel,
  deriveNeeds,
  planContext,
  route,
  startRefusal,
  type ScopeStats,
  type TaskKind,
} from "./index";
import { createFakeAdapter, testEnv } from "./testing";

const turn = { kind: "tutor.turn" as const };
const stats = (over: Partial<ScopeStats> = {}): ScopeStats => ({ scopeTokens: 40_000, passageCount: 200, questionTokens: 40, ...over });

describe("planContext", () => {
  it("retrieves six passages on a ready, fast device", () => {
    const p = planContext(turn, testEnv(), stats());
    expect(p).toMatchObject({ shape: "retrieve", target: "device", why: "local-model-ready", passages: 6, includeSummary: true });
    expect(p.inputTokensEst).toBeLessThanOrEqual(6000);
  });

  it("counts the course card in the device budget (MD-511)", () => {
    const without = planContext(turn, testEnv(), stats({ recentTokens: 800, summaryTokens: 500, questionTokens: 2000 }));
    const withCard = planContext(turn, testEnv(), stats({ recentTokens: 800, summaryTokens: 500, questionTokens: 2000, cardTokens: 400 }));
    expect(withCard.inputTokensEst).toBe(without.inputTokensEst + 400 - (without.passages - withCard.passages) * 250);
    expect(withCard.inputTokensEst).toBeLessThanOrEqual(6000);
  });

  it("takes the whole scope to the cloud on a slow device, and says why", () => {
    const p = planContext(turn, testEnv({ deviceSpeed: "slow" }), stats());
    expect(p).toMatchObject({ shape: "whole", target: "cloud", why: "device-too-slow", passages: 0 });
  });

  it("starts on the device on a slow device when the learner chose it", () => {
    expect(planContext(turn, testEnv({ deviceSpeed: "slow", routePref: "device" }), stats())).toMatchObject({ shape: "retrieve", target: "device" });
  });

  it("goes to the cloud when the learner prefers it, and not when the work must stay on the device", () => {
    expect(planContext(turn, testEnv({ routePref: "cloud" }), stats())).toMatchObject({ target: "cloud", shape: "whole", why: "set-to-cloud" });
    expect(planContext({ ...turn, privacy: "device-only" }, testEnv({ routePref: "cloud" }), stats())).toMatchObject({ target: "device" });
    expect(planContext(turn, testEnv({ routePref: "cloud", online: false }), stats())).toMatchObject({ target: "device", why: "offline" });
    expect(planContext(turn, testEnv({ routePref: "cloud", cloudBudgetExhausted: true }), stats())).toMatchObject({ target: "device" });
  });

  it("sends a Web turn to the cloud", () => {
    const p = planContext(turn, testEnv(), stats({ web: true }));
    expect(p).toMatchObject({ target: "cloud", why: "web-on" });
    expect(p.decision).toMatchObject({ action: "run", modelClass: "cloudTools" });
  });

  it("sends a mode that needs the whole course to the cloud", () => {
    expect(planContext({ ...turn, mode: "quiz" }, testEnv(), stats({ needsWholeCourse: true }))).toMatchObject({ target: "cloud", shape: "whole", why: "mode-needs-whole-context" });
    expect(planContext({ ...turn, scope: { tokens: 90_000, kind: "whole" } }, testEnv(), stats())).toMatchObject({ target: "cloud", why: "mode-needs-whole-context" });
  });

  it("sends a long thread without a summary, or a large image, to the cloud", () => {
    expect(planContext(turn, testEnv(), stats({ threadTokens: 4000 }))).toMatchObject({ target: "cloud", why: "thread-too-long" });
    expect(planContext(turn, testEnv(), stats({ threadTokens: 4000, summaryTokens: 400 }))).toMatchObject({ target: "device" });
    expect(planContext(turn, testEnv(), stats({ imageTokens: 3000 }))).toMatchObject({ target: "cloud", why: "image-too-large" });
  });

  it("drops passages, then the summary, then moves to the cloud when the prompt will not fit", () => {
    const tight = planContext(turn, testEnv(), stats({ questionTokens: 3400, summaryTokens: 500, recentTokens: 800 }));
    expect(tight.target).toBe("device");
    expect(tight.passages).toBeLessThan(6);
    expect(tight.passages).toBeGreaterThanOrEqual(TUTOR_DEVICE_BUDGET.passagesMin);
    expect(tight.inputTokensEst).toBeLessThanOrEqual(6000);
    const noSummary = planContext(turn, testEnv(), stats({ questionTokens: 3600, summaryTokens: 500, recentTokens: 800 }));
    expect(noSummary).toMatchObject({ target: "device", includeSummary: false });
    const huge = planContext(turn, testEnv(), stats({ questionTokens: 6000 }));
    expect(huge).toMatchObject({ target: "cloud", why: "too-large-for-device" });
  });

  it("retrieves in the cloud when the scope is too big for one prompt", () => {
    const p = planContext(turn, testEnv({ routePref: "cloud" }), stats({ scopeTokens: CLOUD_WHOLE_SCOPE_MAX_TOKENS + 1 }));
    expect(p).toMatchObject({ shape: "retrieve", target: "cloud", passages: 12 });
    expect(planContext(turn, testEnv({ routePref: "cloud" }), stats({ scopeTokens: 0, passageCount: 0 }))).toMatchObject({ shape: "retrieve", target: "cloud" });
  });

  it("reports the Kernel's own answer when the turn would be queued or rejected", () => {
    expect(planContext(turn, testEnv({ online: false, device: "unavailable" }), stats())).toMatchObject({ target: null, decision: { action: "queue" } });
    expect(planContext(turn, testEnv({ device: "unavailable", cloudBudgetExhausted: true }), stats())).toMatchObject({ target: null, decision: { action: "reject", code: "CLOUD_LIMIT_REACHED" } });
    expect(planContext(turn, testEnv({ policyDeviceOnly: true }), stats({ web: true }))).toMatchObject({ target: null, decision: { action: "reject", code: "NEEDS_CLOUD_BUT_DEVICE_ONLY" } });
  });

  it("is never in the cloud for a device-only workspace, and never reads the whole scope on the device (property)", () => {
    const envs = fc.record({
      online: fc.boolean(),
      device: fc.constantFrom("ready", "downloading", "unavailable" as const),
      deviceSpeed: fc.constantFrom("fast", "slow", "unknown" as const),
      policyDeviceOnly: fc.boolean(),
      cloudBudgetExhausted: fc.boolean(),
      routePref: fc.constantFrom("auto", "device", "cloud" as const),
      context: fc.constantFrom("window", "worker", "extension" as const),
    });
    const stat = fc.record({
      scopeTokens: fc.integer({ min: 0, max: 2_000_000 }),
      passageCount: fc.integer({ min: 0, max: 5000 }),
      questionTokens: fc.integer({ min: 1, max: 8000 }),
      summaryTokens: fc.option(fc.integer({ min: 0, max: 900 }), { nil: undefined }),
      recentTokens: fc.option(fc.integer({ min: 0, max: 1500 }), { nil: undefined }),
      threadTokens: fc.option(fc.integer({ min: 0, max: 9000 }), { nil: undefined }),
      imageTokens: fc.option(fc.integer({ min: 0, max: 5000 }), { nil: undefined }),
      web: fc.boolean(),
      needsWholeCourse: fc.boolean(),
    });
    fc.assert(
      fc.property(envs, stat, (env, s) => {
        const e = testEnv(env);
        const p = planContext(turn, e, s);
        if (e.policyDeviceOnly) expect(p.target).not.toBe("cloud");
        if (p.target === "device") {
          expect(p.shape).toBe("retrieve");
          expect(p.inputTokensEst).toBeLessThanOrEqual(6000);
          expect(p.passages).toBeLessThanOrEqual(TUTOR_DEVICE_BUDGET.passagesMax);
          expect(e.context ?? "window").toBe("window");
        }
        if (p.shape === "whole") expect(p.target).toBe("cloud");
        if (p.target === "cloud") expect(e.cloudBudgetExhausted).toBe(false);
        if (p.target === "cloud") expect(e.online).toBe(true);
        // the plan's target is the router's
        expect(p.target).toBe(p.decision.action === "run" ? p.decision.target : null);
      }),
      { numRuns: 400 },
    );
  });
});

describe("the new task kinds and Env fields", () => {
  const newKinds: TaskKind[] = ["intent", "syllabus.parse", "course.roadmap", "web.search", "web.fetch", "source.digest", "source.read", "tutor.turn", "tutor.summarize", "tutor.live", "visual.block", "cards.make", "audio.overview", "suggest", "code.explain"];
  const small = (kind: TaskKind, over = {}) => ({ kind, inputTokensEst: 300, ...over });

  it("has a profile for every new kind, and the ones the architecture says are cloud only start in the cloud", () => {
    for (const k of newKinds) expect(TASK_PROFILES[k].kind).toBe(k);
    expect([...REBUILD_TASK_KINDS].sort()).toEqual([...newKinds].sort());
    for (const k of ["course.roadmap", "web.search", "web.fetch", "tutor.live", "audio.overview"] as const) expect(TASK_PROFILES[k].start).toBe("cloud");
    for (const k of ["intent", "syllabus.parse", "source.digest", "tutor.turn", "tutor.summarize", "visual.block", "cards.make", "suggest", "code.explain"] as const) expect(TASK_PROFILES[k].start).toBe("device");
    for (const k of ["tutor.summarize", "suggest", "source.digest", "cards.make"] as const) expect(TASK_PROFILES[k].urgency).toBe("background");
  });

  it("starts on the device, and moves to the cloud for the reasons in the table", () => {
    expect(route(small("tutor.turn"), testEnv())).toMatchObject({ action: "run", target: "device" });
    expect(route(small("web.search"), testEnv())).toMatchObject({ action: "run", target: "cloud", modelClass: "cloudSmart" });
    expect(route(small("web.fetch", { needs: ["url-context"] }), testEnv())).toMatchObject({ target: "cloud", modelClass: "cloudTools" });
    expect(route(small("web.search", { needs: ["grounding"] }), testEnv())).toMatchObject({ target: "cloud", modelClass: "cloudTools" });
    expect(route(small("tutor.live", { needs: ["live"] }), testEnv({ device: "unavailable" }))).toMatchObject({ target: "cloud" });
    expect(route(small("syllabus.parse", { inputTokensEst: 2000 }), testEnv())).toMatchObject({ target: "device" });
    expect(route(small("syllabus.parse", { inputTokensEst: 5000 }), testEnv())).toMatchObject({ target: "cloud", reason: "too-large-for-device" });
    expect(route(small("syllabus.parse", { needs: ["pdf"] }), testEnv())).toMatchObject({ target: "cloud" });
    expect(route(small("web.search"), testEnv({ online: false }))).toMatchObject({ action: "queue" });
  });

  it("does not let an intent or summary leave the device by escalation", () => {
    expect(TASK_PROFILES.intent.escalatesOn).toEqual([]);
    expect(TASK_PROFILES["tutor.summarize"].escalatesOn).toEqual([]);
    expect(TASK_PROFILES.suggest.escalatesOn).toEqual([]);
  });

  it("refuses to switch the cloud-only kinds onto the device", () => {
    for (const k of ["web.search", "web.fetch", "tutor.live"] as const) expect(startRefusal(k, "device")).toBe("device-cannot");
    expect(startRefusal("course.roadmap", "device")).toBeNull();
    expect(startRefusal("audio.overview", "device")).toBeNull();
  });

  it("treats a worker and an extension service worker as having no on-device model, and a window as having one", () => {
    expect(route(small("tutor.turn"), testEnv({ context: "window" }))).toMatchObject({ target: "device" });
    expect(route(small("tutor.turn"), testEnv({ context: "worker" }))).toMatchObject({ target: "cloud", reason: "no-local-model" });
    expect(route(small("tutor.turn"), testEnv({ context: "extension", online: false }))).toMatchObject({ action: "queue" });
    expect(route(small("tutor.turn", { privacy: "device-only" }), testEnv({ context: "worker" }))).toMatchObject({ action: "reject", code: "NEEDS_LOCAL_MODEL" });
  });

  it("applies the Route sheet: cloud for device-start kinds, never for kinds that stay on the device, device lifts the slow rule", () => {
    expect(route(small("explain"), testEnv({ routePref: "cloud" }))).toMatchObject({ target: "cloud", reason: "set-to-cloud" });
    expect(route(small("pack.quick"), testEnv({ routePref: "cloud" }))).toMatchObject({ target: "device" });
    expect(route(small("explain"), testEnv({ routePref: "auto" }))).toMatchObject({ target: "device" });
    expect(route(small("explain"), testEnv({ deviceSpeed: "slow" }))).toMatchObject({ target: "cloud", reason: "device-too-slow" });
    expect(route(small("explain"), testEnv({ deviceSpeed: "slow", routePref: "device" }))).toMatchObject({ target: "device" });
  });

  it("derives the url-context need and passes the URL tool and the trace scope through the Kernel", async () => {
    expect(deriveNeeds({ kind: "web.fetch", parts: [], urlContext: true })).toContain("url-context");
    const adapter = createFakeAdapter(() => "ok");
    const traces: unknown[] = [];
    const kernel = createKernel({ adapter, env: () => testEnv({ context: "window" }), onTrace: (t) => traces.push(t) });
    await kernel.run({ kind: "web.fetch", parts: [{ type: "text", text: "read https://example.com" }], urlContext: true, scopeTrace: { kind: "passages", passageIds: ["p1"], tokens: 250 } });
    expect(adapter.calls[0]).toMatchObject({ urlContext: true, modelClass: "cloudTools" });
    expect(traces[0]).toMatchObject({ kind: "web.fetch", scope: { kind: "passages", passageIds: ["p1"] } });
    expect(traces[0]).not.toHaveProperty("context");
  });
});
