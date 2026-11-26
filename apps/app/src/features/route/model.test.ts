import { describe, expect, it } from "vitest";
import { allowanceOf, deriveRouteState, formatMs, needsPhrase, reasonSentence, routeAriaLabel, type RouteInputs } from "./model";

const base: RouteInputs = { online: true, device: "ready", downloadProgress: 0, deviceSpeed: "fast", firstWordMs: 1800, routePref: "auto", inflight: [], queued: 0, cloudLeft: 142, aiConfigured: true };

describe("deriveRouteState", () => {
  it("shows the device when it is ready", () => {
    expect(deriveRouteState(base, 0)).toEqual({ kind: "device", detail: "Gemma 4 · 1.8 s" });
  });
  it("shows the cloud with the allowance left when the device is not ready", () => {
    expect(deriveRouteState({ ...base, device: "unsupported" }, 0)).toEqual({ kind: "cloud", detail: "Gemini · 142 left today" });
  });
  it("prefers the cloud when the learner asked for it", () => {
    expect(deriveRouteState({ ...base, routePref: "cloud" }, 0).kind).toBe("cloud");
  });
  it("is offline with the queue count", () => {
    expect(deriveRouteState({ ...base, online: false, queued: 2 }, 0)).toEqual({ kind: "offline", detail: "2 queued" });
  });
  it("shows download progress above everything else", () => {
    expect(deriveRouteState({ ...base, device: "downloading", downloadProgress: 0.62, online: false }, 0)).toMatchObject({ kind: "downloading", percent: 62 });
  });
  it("shows a running call with a live timer on its target", () => {
    expect(deriveRouteState({ ...base, inflight: [{ target: "cloud", startedAt: 1000 }] }, 3400)).toEqual({ kind: "cloud", running: true, detail: "Gemini · 2.4 s" });
  });
  it("never shows a live counter for a device call: Warming up while the model starts, a usual time after, else Working", () => {
    const running = { ...base, inflight: [{ target: "device" as const, startedAt: 1000 }] };
    expect(deriveRouteState({ ...running, warming: true }, 12_000)).toEqual({ kind: "device", running: true, detail: "Gemma 4 · Warming up" });
    expect(deriveRouteState({ ...running, typicalMs: 1300 }, 40_000)).toEqual({ kind: "device", running: true, detail: "Gemma 4 · usually 1.3 s" });
    expect(deriveRouteState({ ...running, typicalMs: null }, 40_000)).toEqual({ kind: "device", running: true, detail: "Gemma 4 · working" });
  });
  it("says Warming up while the start-up warm-up runs and nothing else does", () => {
    expect(deriveRouteState({ ...base, warming: true }, 0)).toEqual({ kind: "device", detail: "Gemma 4 · Warming up" });
  });
  it("has a label for every state", () => {
    for (const s of [deriveRouteState(base, 0), deriveRouteState({ ...base, online: false }, 0), deriveRouteState({ ...base, device: "downloading" }, 0)]) {
      expect(routeAriaLabel(s)).toMatch(/\./);
    }
  });
});

describe("wording", () => {
  it("names what the cloud was needed for", () => {
    expect(needsPhrase(["pdf", "tools.search"])).toBe("read a PDF and search the web");
    expect(needsPhrase(undefined)).toBeNull();
    expect(reasonSentence({ target: "cloud", reason: "needs-cloud-capability", needs: ["pdf"] })).toContain("read a PDF");
    expect(reasonSentence({ target: "device", reason: "device-too-slow" })).toBe("Ran on this device because the cloud could not be used just then.");
  });
  it("says when the cloud call was retried", () => {
    const trace = { target: "cloud" as const, reason: "no-local-model" as const, retries: { count: 2, waitedMs: 9000 } };
    expect(reasonSentence(trace)).toContain("Retried 2×, after waiting 9 s.");
    expect(reasonSentence({ ...trace, retries: undefined })).not.toContain("Retried");
  });
  it("says when the fast model stood in", () => {
    expect(reasonSentence({ target: "cloud", reason: "needs-cloud-capability", needs: ["long-output"], cloudTier: "fast" })).toContain("Built on the fast model");
  });
  it("formats times", () => {
    expect(formatMs(340)).toBe("340 ms");
    expect(formatMs(1234)).toBe("1.2 s");
    expect(formatMs(15_400)).toBe("15 s");
  });
  it("computes the allowance and the next reset", () => {
    const now = new Date(2026, 10, 24, 13, 0).getTime();
    const a = allowanceOf(58, 200, now);
    expect(a.left).toBe(142);
    expect(new Date(a.resetsAt).getHours()).toBe(0);
    expect(a.resetsAt).toBeGreaterThan(now);
    expect(allowanceOf(300, 200, now).left).toBe(0);
  });
});
