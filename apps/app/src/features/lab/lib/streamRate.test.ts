import { describe, expect, it } from "vitest";
import { MIN_STREAM_MS, streamRate } from "./streamRate";

describe("streamRate", () => {
  it("measures tokens per second over the streaming time", () => {
    expect(streamRate({ firstChunkMs: 5700, latencyMs: 6000, outTokensEst: 49 })).toBeCloseTo(163.3, 1);
    expect(streamRate({ firstChunkMs: 800, latencyMs: 1300, outTokensEst: 20 })).toBe(40);
  });

  it("gives no rate when the answer arrived in one piece", () => {
    // The live cold run: first word and whole answer both at 23 s, 52 tokens. The old formula printed 52000.0.
    expect(streamRate({ firstChunkMs: 22999, latencyMs: 23000, outTokensEst: 52 })).toBeNull();
    expect(streamRate({ firstChunkMs: 23000, latencyMs: 23000, outTokensEst: 52 })).toBeNull();
    expect(streamRate({ firstChunkMs: 1000, latencyMs: 1000 + MIN_STREAM_MS - 1, outTokensEst: 52 })).toBeNull();
  });

  it("starts measuring at the threshold", () => {
    expect(streamRate({ firstChunkMs: 1000, latencyMs: 1000 + MIN_STREAM_MS, outTokensEst: 50 })).toBe(250);
  });

  it("gives no rate without a first word, without tokens, or with bad timings", () => {
    expect(streamRate({ firstChunkMs: null, latencyMs: 4000, outTokensEst: 52 })).toBeNull();
    expect(streamRate({ firstChunkMs: 1000, latencyMs: 4000, outTokensEst: 0 })).toBeNull();
    expect(streamRate({ firstChunkMs: 5000, latencyMs: 4000, outTokensEst: 52 })).toBeNull();
    expect(streamRate({ firstChunkMs: 1000, latencyMs: Number.NaN, outTokensEst: 52 })).toBeNull();
    expect(streamRate({ firstChunkMs: 1000, latencyMs: 4000, outTokensEst: Number.NaN })).toBeNull();
  });

  it("never reports more tokens per second than the tokens over the threshold allow", () => {
    for (let gap = 0; gap <= 2000; gap += 7) {
      for (const tokens of [1, 52, 400]) {
        const rate = streamRate({ firstChunkMs: 3000, latencyMs: 3000 + gap, outTokensEst: tokens });
        if (rate !== null) expect(rate).toBeLessThanOrEqual(tokens / (MIN_STREAM_MS / 1000));
      }
    }
  });
});
