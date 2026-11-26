import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BuildBusyError, BuildExistsError, createPackBuilder, memoryCheckpointStore, type BuildOptionsInput } from "./index";
import { assignStableIds } from "./ids";
import { selectUnits } from "./select";
import { harness, loadPrompts, loadProfiles, textSource, type FixtureOptions } from "./test-utils";

const prompts = loadPrompts();
const profile = loadProfiles()["medicine"]!;
const options = (over: Partial<BuildOptionsInput> = {}): BuildOptionsInput => ({ title: "Cardiac output", profile, level: "MBBS", language: "en", ...over });

function setup(fixture: FixtureOptions = {}, store = memoryCheckpointStore()) {
  const h = harness(fixture);
  const builder = createPackBuilder({ kernel: h.kernel, prompts, store, newId: () => "build-1" });
  return { ...h, builder, store };
}

describe("one run per build", () => {
  it("refuses a second start or resume on a build that is running, and lets the first finish", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const h = setup({ gate: () => gate });
    const first = h.builder.start({ sources: [textSource()], options: options() });
    await new Promise((r) => setTimeout(r, 20));
    await expect(h.builder.start({ sources: [textSource()], options: options() })).rejects.toBeInstanceOf(BuildBusyError);
    await expect(h.builder.resume("build-1", [textSource()])).rejects.toBeInstanceOf(BuildBusyError);
    release();
    expect((await first).status).toMatch(/complete/);
    // The lock is free again afterwards.
    await expect(h.builder.resume("build-1", [textSource()])).resolves.toBeDefined();
  });

  it("does not overwrite a saved build that can still be resumed, but can rebuild a finished one", async () => {
    const h = setup({ fail: (n) => (n >= 2 ? Object.assign(new Error("429"), { status: 429 }) : undefined) });
    const paused = await h.builder.start({ sources: [textSource()], options: options({ concurrency: 1 }) });
    expect(paused.status).toBe("paused");
    await expect(h.builder.start({ sources: [textSource()], options: options() })).rejects.toBeInstanceOf(BuildExistsError);
    expect((await h.builder.load("build-1"))?.status).toBe("paused");

    const done = setup();
    expect((await done.builder.start({ sources: [textSource()], options: options() })).status).toMatch(/complete/);
    expect((await done.builder.start({ sources: [textSource()], options: options() })).status).toMatch(/complete/);
  });

  it("runs the next start after a failed first one released the lock", async () => {
    const h = setup();
    await expect(h.builder.start({ sources: [], options: options() })).rejects.toBeDefined();
    expect((await h.builder.start({ sources: [textSource()], options: options() })).status).toMatch(/complete/);
  });
});

describe("a pause stops the sibling lanes", () => {
  it("aborts the calls the other lanes have in flight when one lane pauses the build", async () => {
    const h = setup();
    const original = h.adapter.generate.bind(h.adapter);
    const signals: AbortSignal[] = [];
    let n = 0;
    h.adapter.generate = async (req, onChunk) => {
      n += 1;
      if (n <= 1) return original(req, onChunk); // the outline
      const text = req.parts.map((part) => (part.type === "text" ? part.text : "")).join("\n");
      if (/name="conceptTitle"[^>]*>>>\nStroke volume/.test(text)) throw Object.assign(new Error("429"), { status: 429 });
      // The other lanes wait until they are told to stop.
      if (req.signal) signals.push(req.signal);
      return new Promise((_res, rej) => req.signal?.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true }));
    };
    const outcome = await h.builder.start({ sources: [textSource()], options: options({ concurrency: 3 }) });
    expect(outcome.status).toBe("paused");
    expect(signals.length).toBeGreaterThanOrEqual(2);
    expect(signals.every((s) => s.aborted)).toBe(true);
  });
});

describe("tokens of a first call survive a failed repair", () => {
  it("counts the first call when the repair call is rate limited", async () => {
    const h = setup({ breakSection: () => true });
    const original = h.adapter.generate.bind(h.adapter);
    let sectionCalls = 0;
    h.adapter.generate = async (req, onChunk) => {
      if (req.system?.includes("teaching content")) {
        sectionCalls += 1;
        if (sectionCalls >= 2) throw Object.assign(new Error("429"), { status: 429 });
      }
      return original(req, onChunk);
    };
    const outcome = await h.builder.start({ sources: [textSource()], options: options({ concurrency: 1 }) });
    expect(outcome.status).toBe("paused");
    expect(outcome.state.usageByStep["sections"]?.calls ?? 0).toBeGreaterThanOrEqual(1);
  });
});

describe("selectUnits", () => {
  const units = Array.from({ length: 10 }, (_, i) => ({ id: `u${i}`, bytes: 100 }));
  const texts = units.map((_u, i) => (i === 7 ? "the baroreflex adjusts blood pressure through the vagus nerve" : `filler paragraph number ${i}`));
  const textOf = (id: string) => texts[Number(id.slice(1))];

  it("takes everything when it fits", () => {
    expect(selectUnits({ concept: { title: "x", summary: "y", unitIds: ["u1", "u2"] }, index: 0, total: 3, units, budget: 1000, textOf })).toEqual(["u1", "u2"]);
  });

  it("picks the units that talk about the concept, not the first ones", () => {
    const chosen = selectUnits({ concept: { title: "Baroreflex", summary: "adjusts blood pressure", unitIds: units.map((u) => u.id) }, index: 2, total: 3, units, budget: 200, textOf });
    expect(chosen).toContain("u7");
    expect(chosen).not.toEqual(["u0", "u1"]);
  });

  it("gives different concepts different windows of a PDF that has no text and no pages", () => {
    const pick = (index: number) => selectUnits({ concept: { title: "t", summary: "s", unitIds: units.map((u) => u.id) }, index, total: 5, units, budget: 200, textOf: () => undefined });
    expect(pick(0)).not.toEqual(pick(4));
    expect(pick(0)).toContain("u0");
    expect(pick(4)).toContain("u8");
  });

  it("property: within the budget, in reading order, deterministic, and never empty when there are units", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 500 }), { minLength: 1, maxLength: 30 }), fc.integer({ min: 1, max: 1500 }), fc.nat(9), (sizes, budget, index) => {
        const us = sizes.map((bytes, i) => ({ id: `u${i}`, bytes }));
        const input = { concept: { title: "alpha beta", summary: "gamma", unitIds: us.map((u) => u.id) }, index, total: 10, units: us, budget, textOf: (id: string) => `word${id}` };
        const out = selectUnits(input);
        expect(out).toEqual(selectUnits(input));
        expect(out.length).toBeGreaterThan(0);
        const order = out.map((id) => Number(id.slice(1)));
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        const used = out.reduce((n, id) => n + us[Number(id.slice(1))]!.bytes, 0);
        expect(out.length === 1 || used <= budget).toBe(true);
      }),
    );
  });
});

describe("stable ids and numbers", () => {
  const prev = [{ id: "q1", text: "A tank holds 40 litres and drains at 5 litres per minute. How long until it is empty?" }];

  it("does not reuse a question id when only the numbers changed", () => {
    const ids = assignStableIds(["A tank holds 60 litres and drains at 5 litres per minute. How long until it is empty?"], (t) => t, prev, () => "fresh");
    expect(ids).toEqual(["fresh"]);
  });

  it("still reuses the id when the wording changed a little and the numbers did not", () => {
    const ids = assignStableIds(["A tank holds 40 litres and drains at 5 litres per minute. How long until it is empty then?"], (t) => t, prev, () => "fresh");
    expect(ids).toEqual(["q1"]);
  });

  it("property: texts whose numbers differ never share an id", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999 }), fc.integer({ min: 0, max: 999 }), (a, b) => {
        fc.pre(a !== b);
        const ids = assignStableIds([`Find the force when the mass is ${b} kg and the acceleration is 2 m s`], (t) => t, [{ id: "old", text: `Find the force when the mass is ${a} kg and the acceleration is 2 m s` }], () => "fresh");
        expect(ids).toEqual(["fresh"]);
      }),
    );
  });
});
