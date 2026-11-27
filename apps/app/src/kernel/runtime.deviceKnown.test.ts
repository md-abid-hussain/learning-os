import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/auth/firebase", () => ({ getServices: () => ({ ai: {} }), getCreditsAI: () => null, quotaRouteAll: false }));
vi.mock("./remoteSettings", () => ({ currentModels: () => ({}), currentPacing: () => ({ maxConcurrent: 3, perMinute: 600 }), loadRemoteSettings: async () => undefined }));
vi.mock("./firebaseAdapter", () => ({
  DEFAULT_MODELS: {},
  createFirebaseAdapter: () => ({ routes: () => ({}), prepareDevice: async () => undefined, generate: async () => ({ text: "x", source: "cloud" }) }),
}));

describe("a run just after a page load waits for the first device check", () => {
  beforeEach(() => {
    vi.resetModules();
    (globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory();
  });

  it("is released when the check answers", async () => {
    let answer!: (v: string) => void;
    (globalThis as { LanguageModel?: unknown }).LanguageModel = { availability: () => new Promise<string>((r) => (answer = r)) };
    const rt = await import("./runtime");
    let released = false;
    const waiting = rt.whenDeviceKnown(5000).then(() => (released = true));
    const check = rt.refreshDeviceStatus();
    await new Promise((r) => setTimeout(r, 30));
    expect(released).toBe(false);
    answer("available");
    await check;
    await waiting;
    expect(released).toBe(true);
    // Known for good: the next run does not wait.
    const t0 = Date.now();
    await rt.whenDeviceKnown(5000);
    expect(Date.now() - t0).toBeLessThan(50);
  });

  it("gives up after the limit when no check ever answers, once", async () => {
    delete (globalThis as { LanguageModel?: unknown }).LanguageModel;
    const rt = await import("./runtime");
    const t0 = Date.now();
    await rt.whenDeviceKnown(60);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(50);
    const t1 = Date.now();
    await rt.whenDeviceKnown(5000);
    expect(Date.now() - t1).toBeLessThan(50);
  });
});
