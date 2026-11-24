import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { dayKey, KEEP_DAYS, parseMeter, recordRun, summarize, type MeterData } from "./shareMeter";

const DAY = 86_400_000;
const NOON = new Date(2026, 10, 20, 12).getTime();

const run = (target: "device" | "cloud", overrides = {}) => ({
  target,
  kind: "hint" as const,
  fellBack: false,
  reason: target === "device" ? ("local-model-ready" as const) : ("no-local-model" as const),
  at: NOON,
  ...overrides,
});

describe("share meter", () => {
  it("counts runs by where they ran, by kind, and cloud runs by reason", () => {
    let data: MeterData = {};
    data = recordRun(data, run("device"));
    data = recordRun(data, run("device", { kind: "grade" }));
    data = recordRun(data, run("cloud", { reason: "too-large-for-device" }));
    data = recordRun(data, run("cloud", { fellBack: true, reason: "local-model-ready" }));
    const s = summarize(data, NOON);
    expect(s).toMatchObject({ total: 4, device: 2, cloud: 2 });
    expect(s.cloudReasons.map((r) => r.reason).sort()).toEqual(["fell-back", "too-large-for-device"]);
    expect(s.kinds.find((k) => k.kind === "hint")).toEqual({ kind: "hint", device: 1, cloud: 2 });
  });

  it("only sums the last 7 days and prunes old ones", () => {
    let data: MeterData = recordRun({}, run("device", { at: NOON - 8 * DAY }));
    data = recordRun(data, run("cloud", { at: NOON - 6 * DAY }));
    expect(summarize(data, NOON)).toMatchObject({ device: 0, cloud: 1 });
    data = recordRun(data, run("device", { at: NOON + 40 * DAY }));
    expect(Object.keys(data)).not.toContain(dayKey(NOON - 8 * DAY));
    expect(Object.keys(data).length).toBeLessThanOrEqual(KEEP_DAYS);
  });

  it("survives a reload: what is stored parses back to the same counts", () => {
    const data = recordRun(recordRun({}, run("device")), run("cloud"));
    expect(summarize(parseMeter(JSON.stringify(data)), NOON)).toEqual(summarize(data, NOON));
  });

  it("treats corrupt storage as empty", () => {
    for (const raw of [null, "", "{", "[]", "42", '{"x":1}', '{"2026-11-20":{"device":"a"}}']) {
      expect(summarize(parseMeter(raw), NOON).total).toBe(0);
    }
  });

  it("property: total equals the number of runs recorded, device plus cloud", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom("device", "cloud"), fc.integer({ min: 0, max: 6 })), { maxLength: 60 }), (runs) => {
        let data: MeterData = {};
        for (const [target, ago] of runs) data = recordRun(data, run(target as "device" | "cloud", { at: NOON - ago * DAY }));
        const s = summarize(data, NOON);
        const reasons = s.cloudReasons.reduce((n, r) => n + r.count, 0);
        return s.total === runs.length && s.device + s.cloud === s.total && reasons === s.cloud;
      }),
    );
  });
});
