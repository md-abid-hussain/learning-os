import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { TASK_PROFILES, createKernel, effectiveProfile, parseStartOverrides, resolveStarts, route, sanitizeStartOverrides, startRefusal, type Env, type TaskKind } from "./index";
import { createFakeAdapter, testEnv } from "./testing";

const kinds = Object.keys(TASK_PROFILES) as TaskKind[];
const withStarts = (layers: Parameters<typeof resolveStarts>[0], over: Partial<Env> = {}): Env => testEnv({ starts: resolveStarts(layers), ...over });

/** Run a task through a real Kernel with a fake model, and say where the fake model was asked to run it. */
async function runOn(kind: TaskKind, env: Env) {
  const adapter = createFakeAdapter((req) => ({ text: "ok", source: req.mode === "ONLY_IN_CLOUD" ? "cloud" : "device" }));
  const kernel = createKernel({ adapter, env: () => env, limits: { retry: false, buckets: false } });
  const result = await kernel.run({ kind, parts: [{ type: "text", text: "hi" }] });
  if (result.status !== "done") throw new Error("not done");
  return { trace: result.trace, request: adapter.calls[0] };
}

describe("override precedence: local > Remote Config > table", () => {
  it("the table decides when nothing is set", async () => {
    const { trace } = await runOn("hint", withStarts({}));
    expect(trace.target).toBe("device");
    expect(trace.startOverride).toBeUndefined();
  });

  it("Remote Config beats the table", async () => {
    const { trace, request } = await runOn("hint", withStarts({ remote: { hint: "cloud" } }));
    expect(trace).toMatchObject({ target: "cloud", reason: "set-to-cloud", startOverride: "remote", mode: "ONLY_IN_CLOUD" });
    expect(request?.mode).toBe("ONLY_IN_CLOUD");
  });

  it("this browser's choice beats Remote Config, both ways", async () => {
    const toDevice = await runOn("hint", withStarts({ remote: { hint: "cloud" }, local: { hint: "device" } }));
    expect(toDevice.trace.target).toBe("device");
    expect(toDevice.trace.startOverride).toBeUndefined();
    const toCloud = await runOn("hint", withStarts({ remote: { hint: "device" }, local: { hint: "cloud" } }));
    expect(toCloud.trace).toMatchObject({ target: "cloud", startOverride: "local" });
  });

  it("a local switch that breaks a hard limit is ignored and Remote Config applies", () => {
    const starts = resolveStarts({ local: { "pack.quick": "cloud" }, remote: { hint: "cloud" } });
    expect(starts["pack.quick"]).toBeUndefined();
    expect(starts.hint).toEqual({ start: "cloud", source: "remote" });
  });

  it("a switch equal to the table's own setting is not an override", () => {
    expect(resolveStarts({ local: { hint: "device", chat: "cloud" } })).toEqual({});
  });

  it("a switch affects only its own kind", () => {
    const env = withStarts({ local: { hint: "cloud" } });
    expect(route({ kind: "explain", inputTokensEst: 100 }, env)).toMatchObject({ target: "device" });
  });
});

describe("hard limits", () => {
  it("a kind that stays on the device cannot be forced to the cloud, in any layer", async () => {
    for (const kind of kinds.filter((k) => TASK_PROFILES[k].staysOnDevice)) {
      expect(startRefusal(kind, "cloud")).toBe("stays-on-device");
      expect(resolveStarts({ local: { [kind]: "cloud" }, remote: { [kind]: "cloud" } })[kind]).toBeUndefined();
      // Even a hand-built Env that carries the forbidden switch is not obeyed.
      const forged = testEnv({ starts: { [kind]: { start: "cloud", source: "local" } } });
      const { trace } = await runOn(kind, forged);
      expect(trace.target).toBe("device");
    }
  });

  it("a kind the device cannot do cannot be forced onto it", () => {
    for (const kind of ["chat", "agent", "research", "pack.outline", "pack.section", "pack.diagram", "pack.verify"] as const) {
      expect(startRefusal(kind, "device")).toBe("device-cannot");
      expect(resolveStarts({ local: { [kind]: "device" } })[kind]).toBeUndefined();
      const forged = testEnv({ starts: { [kind]: { start: "device", source: "local" } } });
      expect(route({ kind, inputTokensEst: 100 }, forged)).toMatchObject({ action: "run", target: "cloud" });
    }
  });

  it("offline still means the device, even for a kind switched to the cloud", async () => {
    const { trace } = await runOn("hint", withStarts({ local: { hint: "cloud" } }, { online: false }));
    expect(trace).toMatchObject({ target: "device", reason: "offline" });
  });

  it("a device-only workspace or task keeps a switched kind on the device", () => {
    const env = withStarts({ local: { hint: "cloud" } }, { policyDeviceOnly: true });
    expect(route({ kind: "hint", inputTokensEst: 100 }, env)).toMatchObject({ target: "device", reason: "policy-device-only" });
    expect(route({ kind: "hint", inputTokensEst: 100, privacy: "device-only" }, withStarts({ local: { hint: "cloud" } }))).toMatchObject({ target: "device" });
  });

  it("a used-up cloud allowance keeps a switched kind on the device", () => {
    const env = withStarts({ local: { hint: "cloud" } }, { cloudBudgetExhausted: true });
    expect(route({ kind: "hint", inputTokensEst: 100 }, env)).toMatchObject({ target: "device", reason: "cloud-limit-reached" });
  });

  it("a switch to the cloud with no device model ready still runs in the cloud", () => {
    const env = withStarts({ local: { hint: "cloud" } }, { device: "unavailable" });
    expect(route({ kind: "hint", inputTokensEst: 100 }, env)).toMatchObject({ target: "cloud", reason: "set-to-cloud" });
  });
});

describe("a cloud-only kind switched to the device", () => {
  it("runs on the device with the ordinary on-device limits", async () => {
    // "solve" is cloud-only by policy, but the device can attempt it.
    const env = withStarts({ local: { solve: "device" } });
    const { trace, request } = await runOn("solve", env);
    expect(trace).toMatchObject({ target: "device", startOverride: "local", reason: "local-model-ready" });
    expect(request?.maxOutputTokens).toBe(effectiveProfile("solve", env).deviceOutputTokens);
    expect(trace.needs).toBeUndefined();
  });

  it("still goes to the cloud when the task itself needs it (a PDF)", () => {
    const env = withStarts({ local: { solve: "device" } });
    expect(route({ kind: "solve", inputTokensEst: 100, needs: ["pdf"] }, env)).toMatchObject({ target: "cloud", reason: "needs-cloud-capability" });
  });
});

describe("validation and fallback to the table", () => {
  it("bad or missing Remote Config values give no overrides", () => {
    for (const bad of [undefined, null, "", "not json", "[]", "42", '"cloud"', '{"hint":"nowhere"}', '{"nonsense":"cloud"}', '{"hint":1}']) {
      expect(parseStartOverrides(bad)).toEqual({});
    }
  });

  it("good entries survive next to bad ones", () => {
    expect(parseStartOverrides('{"hint":"cloud","grade":"gpu","bogus":"cloud","pack.quick":"cloud","__proto__":"cloud"}')).toEqual({ hint: "cloud" });
  });

  it("never throws or invents a kind, whatever it is given (property)", () => {
    fc.assert(
      fc.property(fc.anything(), (input) => {
        const out = sanitizeStartOverrides(input);
        for (const [kind, start] of Object.entries(out)) {
          expect(kinds).toContain(kind);
          expect(startRefusal(kind as TaskKind, start)).toBeNull();
        }
      }),
    );
  });

  it("local beats remote beats table for every kind and every pair of settings (property)", () => {
    const setting = fc.constantFrom(undefined, "device" as const, "cloud" as const);
    fc.assert(
      fc.property(fc.constantFrom(...kinds), setting, setting, (kind, local, remote) => {
        const got = resolveStarts({ local: local && { [kind]: local }, remote: remote && { [kind]: remote } })[kind];
        const allowed = (s?: "device" | "cloud") => s !== undefined && startRefusal(kind, s) === null;
        const want = allowed(local) ? local : allowed(remote) ? remote : undefined;
        const expected = want && want !== TASK_PROFILES[kind].start ? want : undefined;
        expect(got?.start).toBe(expected);
        if (expected) expect(got?.source).toBe(allowed(local) ? "local" : "remote");
      }),
    );
  });
});
