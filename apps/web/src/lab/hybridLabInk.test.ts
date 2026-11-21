import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createKernel, type GenerateRequest } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "../../../../packages/kernel/src/testing";
import { corpus, editDistance, errorRate, runLab, summarize, type HandwritingSample } from "./hybridLab";
import { linesOf } from "./inkSamples";

const image = { mimeType: "image/png" as const, base64: "iVBORw0KGgo=" };
const render = async () => image;

/** A model that reads every page as `readAs(cloud)`, on the arm the request asks for. */
function setup(readAs: (cloud: boolean) => string[], env = {}) {
  const adapter = createFakeAdapter((req: GenerateRequest) => {
    const cloud = req.mode === "ONLY_IN_CLOUD";
    return { text: JSON.stringify({ readable: true, lines: readAs(cloud).map((t) => ({ text: t, confidence: 0.9 })) }), source: cloud ? "cloud" : "device" };
  });
  const kernel = createKernel({ adapter, env: () => testEnv(env), limits: { buckets: false, retry: false } });
  return { adapter, kernel };
}

describe("scoring a read", () => {
  it("is 0 for the same text ignoring case and spacing, and 1 at worst", () => {
    expect(errorRate("x = 7", "X  =  7")).toBe(0);
    expect(errorRate("x = 7", "")).toBe(1);
    expect(errorRate("abcd", "abxd")).toBeCloseTo(0.25);
    expect(errorRate("ab", "zzzzzzzz")).toBe(1);
  });
  it("property: edit distance is symmetric, zero only for equal text, and at most the longer length", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 20 }), fc.string({ maxLength: 20 }), (a, b) => {
        const d = editDistance(a, b);
        expect(d).toBe(editDistance(b, a));
        expect(d === 0).toBe(a === b);
        expect(d).toBeLessThanOrEqual(Math.max(a.length, b.length));
        expect(d).toBeGreaterThanOrEqual(Math.abs(a.length - b.length));
      }),
    );
  });
  it("splits the owner's typed lines", () => {
    expect(linesOf(" x = 1 \r\n\r\n y = 2\n")).toEqual(["x = 1", "y = 2"]);
  });
});

describe("the handwriting case in the lab", () => {
  it("has bundled samples", () => {
    expect(corpus.handwriting.length).toBeGreaterThanOrEqual(3);
    expect(new Set(corpus.handwriting.map((h) => h.id)).size).toBe(corpus.handwriting.length);
  });

  it("reads each page on both arms through the Kernel, the device arm kept on the device, and scores both", async () => {
    // Each page is told apart by its call order: every page is read twice (device, then cloud).
    let call = 0;
    const adapter = createFakeAdapter((req) => {
      // The rest of the lab runs too; only a page read carries an image, and is answered like this.
      if (!req.parts.some((p) => p.type === "image")) return { text: "", source: req.mode === "ONLY_IN_CLOUD" ? "cloud" : "device" };
      const index = Math.floor(call++ / 2);
      const lines = corpus.handwriting[index]!.lines;
      const cloud = req.mode === "ONLY_IN_CLOUD";
      // The cloud reads it exactly; the device gets the first line's last character wrong.
      const read = cloud ? lines : lines.map((l, i) => (i === 0 ? `${l.slice(0, -1)}#` : l));
      return { text: JSON.stringify({ readable: true, lines: read.map((text) => ({ text, confidence: 0.9 })) }), source: cloud ? "cloud" : "device" };
    });
    const kernel = createKernel({ adapter, env: () => testEnv(), limits: { buckets: false, retry: false } });
    const result = await runLab(kernel, { env: { online: true, deviceReady: true }, renderHandwriting: render });
    expect(result.handwriting).toHaveLength(corpus.handwriting.length);
    const reads = adapter.calls.filter((c) => c.parts.some((p) => p.type === "image"));
    expect(reads.filter((c) => c.mode === "ONLY_ON_DEVICE")).toHaveLength(corpus.handwriting.length);
    expect(reads.filter((c) => c.mode === "ONLY_IN_CLOUD")).toHaveLength(corpus.handwriting.length);
    const summary = summarize(result).handwriting;
    expect(summary.cloud).toMatchObject({ of: corpus.handwriting.length, exact: corpus.handwriting.length, medianErrorRate: 0 });
    expect(summary.device.of).toBe(corpus.handwriting.length);
    expect(summary.device.exact).toBe(0);
    expect(summary.device.medianErrorRate).toBeGreaterThan(0);
    expect(result.handwriting!.every((r) => r.source === "typeset")).toBe(true);
  });

  it("runs the owner's own pages after the bundled ones and marks them as drawn", async () => {
    const drawn: HandwritingSample = { id: "drawn-1", lines: ["a = 1", "b = 2"], source: "drawn", image };
    const { kernel } = setup(() => ["a = 1", "b = 2"]);
    const result = await runLab(kernel, { env: { online: true, deviceReady: true }, drawnSamples: [drawn] });
    expect(result.handwriting).toHaveLength(1);
    expect(result.handwriting![0]).toMatchObject({ id: "drawn-1", source: "drawn", expected: "a = 1\nb = 2" });
    expect(summarize(result).handwriting.device).toMatchObject({ of: 1, exact: 1 });
  });

  it("does not count a read that ran in the cloud as an on-device one", async () => {
    const adapter = createFakeAdapter(() => ({ text: JSON.stringify({ readable: true, lines: [{ text: "a = 1", confidence: 0.9 }] }), source: "cloud" }));
    const kernel = createKernel({ adapter, env: () => testEnv(), limits: { buckets: false, retry: false } });
    const result = await runLab(kernel, { env: { online: true, deviceReady: true }, drawnSamples: [{ id: "d", lines: ["a = 1"], source: "drawn", image }] });
    expect(result.handwriting![0]!.device.status).toBe("failed");
    expect(summarize(result).handwriting.device.of).toBe(0);
  });

  it("scores an unreadable page as entirely wrong and counts it as unsure", async () => {
    const adapter = createFakeAdapter((req) => ({ text: JSON.stringify({ readable: false, lines: [] }), source: req.mode === "ONLY_IN_CLOUD" ? "cloud" : "device" }));
    const kernel = createKernel({ adapter, env: () => testEnv(), limits: { buckets: false, retry: false } });
    const result = await runLab(kernel, { env: { online: true, deviceReady: true }, drawnSamples: [{ id: "d", lines: ["a = 1"], source: "drawn", image }] });
    expect(summarize(result).handwriting.device).toMatchObject({ of: 1, medianErrorRate: 1, unsure: 1, exact: 0 });
  });

  it("skips the device arm with no local model and the cloud arm offline, saying why", async () => {
    const { kernel, adapter } = setup(() => ["a = 1"], { device: "unavailable" });
    const noDevice = await runLab(kernel, { env: { online: true, deviceReady: false }, drawnSamples: [{ id: "d", lines: ["a = 1"], source: "drawn", image }] });
    expect(noDevice.handwriting![0]!.device).toEqual({ status: "skipped", why: "no-local-model" });
    expect(adapter.calls.every((c) => c.mode === "ONLY_IN_CLOUD")).toBe(true);
    const offline = setup(() => ["a = 1"], { online: false });
    const result = await runLab(offline.kernel, { env: { online: false, deviceReady: true }, drawnSamples: [{ id: "d", lines: ["a = 1"], source: "drawn", image }] });
    expect(result.handwriting![0]!.cloud).toEqual({ status: "skipped", why: "offline" });
    expect(summarize(result).notRun.some((n) => n.what === "handwriting")).toBe(true);
  });

  it("leaves the bundled samples out when no picture maker is given, and tolerates results saved before the case existed", async () => {
    const { kernel, adapter } = setup(() => ["a"]);
    const result = await runLab(kernel, { env: { online: true, deviceReady: true } });
    expect(result.handwriting).toEqual([]);
    expect(adapter.calls.every((c) => !c.parts.some((p) => p.type === "image"))).toBe(true);
    const { handwriting: _gone, ...old } = result;
    expect(summarize(old).handwriting).toMatchObject({ items: 0, device: { of: 0, medianErrorRate: null } });
  });
});
