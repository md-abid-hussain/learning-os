import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { addSample, coldStartSentence, firstWordSentence, isSample, MAX_SAMPLES, parseSamples, shouldWarmUp, speedOf, typicalFirstWordMs } from "./deviceSpeed";

const trace = (over = {}) => ({ kind: "hint" as const, target: "device" as const, firstChunkMs: 2900, inTokensEst: 200, fellBack: false, ...over });

describe("which runs count as speed samples", () => {
  it("never counts a run before the model is warm", () => {
    expect(isSample(trace(), false)).toBe(false);
    expect(isSample(trace(), true)).toBe(true);
  });
  it("ignores cloud runs, fallbacks, runs that never streamed, long prompts and the warm-up", () => {
    expect(isSample(trace({ target: "cloud" }), true)).toBe(false);
    expect(isSample(trace({ fellBack: true }), true)).toBe(false);
    expect(isSample(trace({ firstChunkMs: null }), true)).toBe(false);
    expect(isSample(trace({ inTokensEst: 5000 }), true)).toBe(false);
    expect(isSample(trace({ kind: "warmup" }), true)).toBe(false);
  });
});

describe("rolling first-word time", () => {
  it("keeps the last few and reports the median", () => {
    let samples: number[] = [];
    for (const ms of [9000, 2000, 2500, 3000, 2800, 2600]) samples = addSample(samples, ms);
    expect(samples).toHaveLength(MAX_SAMPLES);
    expect(typicalFirstWordMs(samples)).toBe(2600);
  });
  it("is unknown with no sample, and with one sample the device is not classified yet", () => {
    expect(typicalFirstWordMs([])).toBeNull();
    expect(speedOf([60_000])).toBe("unknown");
    expect(speedOf([1000, 9500])).toBe("unknown");
  });
  it("one slow run among warm ones does not make a device slow", () => {
    expect(speedOf([2500, 2800, 12_000])).toBe("fast");
    expect(speedOf([7000, 8000, 6500])).toBe("slow");
  });
  it("property: the typical value lies within the kept samples", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 60_000 }), { minLength: 1, maxLength: 30 }), (xs) => {
        const kept = xs.reduce<number[]>(addSample, []);
        const typical = typicalFirstWordMs(kept)!;
        return kept.length <= MAX_SAMPLES && typical >= Math.min(...kept) && typical <= Math.max(...kept);
      }),
    );
  });
  it("reads storage defensively", () => {
    expect(parseSamples('[2000,"x",-1,null,3000]')).toEqual([2000, 3000]);
    for (const raw of [null, "", "{", "{}", "5"]) expect(parseSamples(raw)).toEqual([]);
  });
  it("words the result", () => {
    expect(firstWordSentence(2940)).toBe("Typical first word about 2.9 s on this device");
    expect(coldStartSentence(12200)).toBe("First answer after opening the app: 12.2 s, while the model loaded.");
    expect(coldStartSentence(null)).toBeNull();
    expect(firstWordSentence(null)).toBeNull();
  });
});

describe("warm-up guard", () => {
  const ok = { device: "ready", isPhone: false, alreadyScheduled: false, kernelReady: true };
  it("runs only for a model already on the device, once, off phones, with a Kernel", () => {
    expect(shouldWarmUp(ok)).toBe(true);
    for (const device of ["checking", "unsupported", "downloadable", "downloading"]) expect(shouldWarmUp({ ...ok, device })).toBe(false);
    expect(shouldWarmUp({ ...ok, isPhone: true })).toBe(false);
    expect(shouldWarmUp({ ...ok, alreadyScheduled: true })).toBe(false);
    expect(shouldWarmUp({ ...ok, kernelReady: false })).toBe(false);
  });
});
