import { SIM_SPECS, SimBlockSchema, type SimName } from "@learning-os/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bfsOrder, cacheFrames, pendulumPeriod, projectilePath, randomGraph, rcVoltage, sortingFrames, withDefaults } from "./simLogic";

describe("simulation logic", () => {
  it("defaults stay inside the schema's bounds and always validate (property)", () => {
    for (const sim of Object.keys(SIM_SPECS) as SimName[]) {
      fc.assert(
        fc.property(fc.dictionary(fc.constantFrom(...Object.keys(SIM_SPECS[sim])), fc.double({ min: -1e9, max: 1e9, noNaN: true })), (params) => {
          const p = withDefaults(sim, params);
          expect(SimBlockSchema.safeParse({ type: "sim", sim, params: p }).success).toBe(true);
        }),
        { numRuns: 30 },
      );
    }
  });
  it("sorting ends sorted and is deterministic per seed", () => {
    const f = sortingFrames(20, 5);
    const last = f.at(-1)!.arr;
    expect(last).toEqual([...last].sort((a, b) => a - b));
    expect(sortingFrames(20, 5)).toEqual(f);
  });
  it("graph search reaches every node of a connected graph", () => {
    fc.assert(fc.property(fc.integer({ min: 3, max: 20 }), fc.integer({ min: 0, max: 9999 }), (n, seed) => {
      expect(bfsOrder(randomGraph(n, seed)).length).toBe(n);
    }));
  });
  it("the cache never holds more than its size and hits are real", () => {
    for (const f of cacheFrames(3, 11)) expect(f.cache.length).toBeLessThanOrEqual(3);
    const frames = cacheFrames(2, 4);
    frames.forEach((f, i) => { if (f.hit) expect(frames[i - 1]!.cache).toContain(f.key); });
  });
  it("physics matches the closed forms", () => {
    const path = projectilePath(20, 45, 10);
    expect(Math.max(...path.map((p) => p.x))).toBeCloseTo((20 * 20 * Math.sin(Math.PI / 2)) / 10, 5);
    expect(pendulumPeriod(1, 9.81)).toBeCloseTo(2.006, 2);
    expect(rcVoltage(5, 1000, 0.001, 1)).toBeCloseTo(5 * (1 - Math.exp(-1)), 6);
  });
});
