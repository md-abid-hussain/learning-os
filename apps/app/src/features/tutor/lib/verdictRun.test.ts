import { createKernel } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "@learning-os/kernel/testing";
import { PackSchema } from "@learning-os/schema";
import { beforeEach, describe, expect, it } from "vitest";
import linear from "../../../../../../samples/packs/linear-equations-argon.pack.json";
import { db } from "@/data/db";
import { loadStudyState, voidEvents } from "@/features/study/lib/learner";
import { packKeyFor } from "@/features/study/lib/store";
import { memoryStudyDeps } from "@/features/study/lib/testing";
import { recordVerdicts } from "./verdictRun";

const pack = PackSchema.parse(linear);
const title = pack.concepts[0]!.title;
const adapterWith = (reply: () => string | Error) => createFakeAdapter(reply, "device");
const kernelFor = (adapter: ReturnType<typeof adapterWith>) => createKernel({ adapter, env: () => testEnv(), limits: { buckets: false, retry: false } });
const kernelWith = (reply: () => string | Error) => kernelFor(adapterWith(reply));
const verdict = (over: Record<string, unknown> = {}) => JSON.stringify({ verdicts: [{ concept: 1, correct: false, confidence: 0.95, answer: "x", ...over }] });
const base = { courseId: "c1", uid: "u1", asked: `Tell me about ${title}`, answer: `${title}: I think 2x = 4 so x = 3`, reply: "Not quite: x = 2." };

describe("recording verdicts end to end (fake model, real store)", () => {
  beforeEach(async () => {
    await Promise.all([db.packs.clear()]);
    await db.packs.put({ id: pack.id, courseId: "c1", unitIndex: 1, title: pack.title, pack, updatedAt: 1 });
  });

  it("writes the miss as an answered event and a card, and says where the model ran", async () => {
    const deps = memoryStudyDeps();
    const noted = await recordVerdicts({ ...base, kernel: kernelWith(() => verdict()), deps });
    expect(noted).toHaveLength(1);
    expect(noted[0]).toMatchObject({ correct: false, ranOn: "device" });
    const state = await loadStudyState(packKeyFor("u1", pack.id), deps);
    expect(Object.keys(state.cards)).toHaveLength(1);
    expect(Object.values(state.concepts).some((c) => c.evidence.incorrect === 1)).toBe(true);
  });

  it("before sign-in has resolved the person: nothing is written, no model call is spent, nothing throws, and the next turn records", async () => {
    const adapter = adapterWith(() => verdict());
    const deps = { ...memoryStudyDeps(), settled: false };
    expect(await recordVerdicts({ ...base, kernel: kernelFor(adapter), deps })).toEqual([]);
    expect(adapter.calls).toHaveLength(0);
    expect(Object.keys((await loadStudyState(packKeyFor("u1", pack.id), deps)).cards)).toHaveLength(0);
    const noted = await recordVerdicts({ ...base, kernel: kernelFor(adapter), deps: { ...deps, settled: true } });
    expect(noted).toHaveLength(1);
  });

  it("can be undone: the mark, its card and its effect on mastery go away", async () => {
    const deps = memoryStudyDeps();
    const [item] = await recordVerdicts({ ...base, kernel: kernelWith(() => verdict()), deps });
    const key = packKeyFor("u1", pack.id);
    expect(Object.keys((await loadStudyState(key, deps)).cards)).toHaveLength(1);
    await voidEvents(item!.packKey, [{ id: item!.eventId, conceptId: item!.conceptId, ts: item!.ts }], { deps });
    const after = await loadStudyState(key, deps);
    expect(Object.keys(after.cards)).toHaveLength(0);
    expect(Object.values(after.concepts).every((c) => c.evidence.attempts === 0)).toBe(true);
    // Undoing again changes nothing.
    await voidEvents(item!.packKey, [{ id: item!.eventId, conceptId: item!.conceptId, ts: item!.ts }], { deps });
    expect(Object.keys((await loadStudyState(key, deps)).cards)).toHaveLength(0);
  });

  it("writes nothing when the turn was aborted before it started, or while the model ran", async () => {
    const deps = memoryStudyDeps();
    const before = new AbortController();
    before.abort();
    expect(await recordVerdicts({ ...base, kernel: kernelWith(() => verdict()), deps, signal: before.signal })).toEqual([]);
    const during = new AbortController();
    const adapter = adapterWith(() => {
      during.abort();
      return verdict();
    });
    expect(await recordVerdicts({ ...base, kernel: kernelFor(adapter), deps, signal: during.signal })).toEqual([]);
    // The model really ran (it was aborted during the call, not before it): only the check after the call kept the event out.
    expect(adapter.calls).toHaveLength(1);
    expect(Object.keys((await loadStudyState(packKeyFor("u1", pack.id), deps)).cards)).toHaveLength(0);
  });

  it("stops between events of one batch when the signal is aborted, keeping what was already written", async () => {
    const deps = memoryStudyDeps();
    const controller = new AbortController();
    const append = deps.events.append.bind(deps.events);
    // The learner leaves right after the first mark is stored.
    deps.events.append = async (...args: Parameters<typeof append>) => {
      const added = await append(...args);
      controller.abort();
      return added;
    };
    const second = pack.concepts[1]!.title;
    const both = JSON.stringify({ verdicts: [{ concept: 1, correct: true, confidence: 0.95, answer: "a" }, { concept: 2, correct: true, confidence: 0.95, answer: "b" }] });
    const noted = await recordVerdicts({ ...base, answer: `${title} and ${second}: both done`, kernel: kernelWith(() => both), deps, signal: controller.signal });
    expect(noted).toHaveLength(1);
    const state = await loadStudyState(packKeyFor("u1", pack.id), deps);
    expect(Object.values(state.concepts).filter((c) => c.evidence.attempts > 0)).toHaveLength(1);
  });

  it("writes nothing when the model fails, returns junk, or is unsure", async () => {
    const deps = memoryStudyDeps();
    expect(await recordVerdicts({ ...base, kernel: kernelWith(() => new Error("model down")), deps })).toEqual([]);
    expect(await recordVerdicts({ ...base, kernel: kernelWith(() => "not json at all"), deps })).toEqual([]);
    expect(await recordVerdicts({ ...base, kernel: kernelWith(() => verdict({ confidence: 0.4 })), deps })).toEqual([]);
    expect(await recordVerdicts({ ...base, kernel: kernelWith(() => verdict({ confidence: 0.7 })), deps })).toEqual([]);
    expect(await recordVerdicts({ ...base, kernel: null, deps })).toEqual([]);
    expect(Object.keys((await loadStudyState(packKeyFor("u1", pack.id), deps)).cards)).toHaveLength(0);
  });

  it("does not call the model at all when nothing in the exchange names a concept", async () => {
    const deps = memoryStudyDeps();
    let called = 0;
    const kernel = kernelWith(() => (called++, verdict()));
    expect(await recordVerdicts({ ...base, asked: "hello", answer: "hi", reply: "hey", kernel, deps })).toEqual([]);
    expect(called).toBe(0);
  });
});
