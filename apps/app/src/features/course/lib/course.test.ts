import type { JobContext } from "@learning-os/jobs";
import type { BuildOutcome, PackBuilder } from "@learning-os/pack-builder";
import { PackSchema, type Job } from "@learning-os/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import linear from "../../../../../../samples/packs/linear-equations-argon.pack.json";
import { db } from "@/data/db";

vi.mock("@/kernel/runtime", () => ({ getKernel: () => null, getModelRoutes: () => null, runTask: vi.fn() }));

import { createUnitBuildHandler, discardUnitBuild, markUnitStopped, packIdFor, savePartialPack, unitOrigin, writeBrief, courseSubject, courseLevel } from "./build";
import { readUnitStates } from "./useUnitStates";
import { savedBuild } from "./testing";
import { SyllabusDraftSchema, buildRoadmap, lightSchema, syllabusJsonSchema, syllabusTask, toCourse, toDraftCourses, type SyllabusDraft } from "./syllabus";
import { nextExamAt, rowFor, saveCourses, updateUnit } from "./store";

const draft: SyllabusDraft = SyllabusDraftSchema.parse({
  term: "Autumn 2026",
  courses: [
    {
      title: "Operating Systems",
      units: [
        { title: "Processes", weeks: "Weeks 1-2", topics: ["PCB", "States"] },
        { title: "Scheduling", topics: ["FCFS", "Round robin"], dependsOn: ["Processes"] },
        { title: "Memory", dependsOn: ["Processes", "Not a unit", "Scheduling"] },
        { title: "Processes", topics: [] },
      ],
      exams: [{ date: "2026-12-05", unitTitles: ["Processes", "scheduling", "Unknown"], label: "Midterm" }],
    },
    { title: "Database Systems", units: [{ title: "SQL" }] },
  ],
});

describe("syllabus to course", () => {
  it("gives stable unique ids, keeps only earlier prerequisites and drops unknown titles", () => {
    const [os, db2] = toDraftCourses(draft);
    expect(os!.id).toBe("c-operating-systems");
    expect(db2!.id).toBe("c-database-systems");
    expect(os!.units.map((u) => u.id)).toEqual(["u-processes", "u-scheduling", "u-memory", "u-processes-2"]);
    expect(os!.deps["u-memory"]).toEqual(["u-processes", "u-scheduling"]);
    expect(os!.deps["u-scheduling"]).toEqual(["u-processes"]);
    expect(os!.exams).toEqual([{ unitIds: ["u-processes", "u-scheduling"], date: "2026-12-05", label: "Midterm" }]);
    expect(toDraftCourses(draft)).toEqual(toDraftCourses(draft));
  });
  it("makes a valid, acyclic roadmap whose units with no stated prerequisite follow the one before", () => {
    const [os] = toDraftCourses(draft);
    const roadmap = buildRoadmap(os!);
    expect(roadmap.nodes.map((n) => n.id)).toEqual(os!.units.map((u) => u.id));
    expect(roadmap.edges.filter((e) => e.to === "u-processes-2")).toEqual([{ from: "u-memory", to: "u-processes-2" }]);
    const course = toCourse(os!, 1, { where: "cloud", auto: true, enrichWithWeb: false });
    expect(course.roadmap?.type).toBe("flow");
    expect(course.units).toHaveLength(4);
  });
  it("asks for structured output on the syllabus kind and keeps the text as data", () => {
    const task = syllabusTask("Week 1: Intro", "2026-11-24");
    expect(task.kind).toBe("syllabus.parse");
    expect(task.schema).toBeTruthy();
    expect(JSON.stringify(task.parts)).toContain("Week 1: Intro");
  });
  it("sends the model a light schema: no length, range or pattern limits (a heavy one is refused as too many states), and the draft schema still enforces them", () => {
    const text = JSON.stringify(syllabusJsonSchema());
    for (const key of ["maxItems", "maxLength", "minLength", "pattern", "minimum", "maximum", "format"]) expect(text).not.toContain(`"${key}"`);
    expect(text).toContain('"courses"');
    expect(lightSchema({ a: [{ maxItems: 3, type: "x" }] })).toEqual({ a: [{ type: "x" }] });
    expect(SyllabusDraftSchema.safeParse({ courses: [{ title: "x".repeat(500), units: [{ title: "u" }] }] }).success).toBe(false);
  });
  it("finds the next exam that has not passed", () => {
    const course = { exams: [{ unitIds: ["a"], date: "2026-01-01" }, { unitIds: ["a"], date: "2026-12-05" }, { unitIds: ["a"], date: "2026-12-01" }] };
    const at = nextExamAt(course, new Date(2026, 10, 24).getTime())!;
    expect(new Date(at).getMonth()).toBe(11);
    expect(new Date(at).getDate()).toBe(1);
    expect(nextExamAt({ exams: [] }, 0)).toBeUndefined();
  });
});

const ctx = (params: Record<string, unknown>): JobContext => ({
  job: { id: "j", kind: "unit.build", params, state: "running", progress: { done: 0, total: 0, label: "" }, where: "cloud", attempts: 1, createdAt: 1, updatedAt: 1 } as Job,
  signal: new AbortController().signal,
  report: () => {},
  checkpoint: async () => {},
  enqueueChild: async () => ({}) as Job,
});

const outcome = (over: Partial<BuildOutcome>): BuildOutcome => ({ status: "complete", state: { sections: {}, flags: [] } as never, report: {} as never, ...over });
const fakeBuilder = (result: BuildOutcome, seen: { starts: number; resumes: number } = { starts: 0, resumes: 0 }, loaded?: unknown): PackBuilder =>
  ({ load: async () => loaded as never, start: async () => (seen.starts++, result), resume: async () => (seen.resumes++, result), store: {} as never }) as PackBuilder;

describe("unit.build", () => {
  beforeEach(async () => {
    await Promise.all([db.courses.clear(), db.packs.clear(), db.kv.clear(), db.builds.clear()]);
    const [os] = toDraftCourses(draft);
    await saveCourses([toCourse(os!, Date.now(), { where: "cloud", auto: true, enrichWithWeb: false })]);
  });
  const pack = PackSchema.parse({ ...linear, id: packIdFor("c-operating-systems", "u-processes") });
  const brief = async () => "x".repeat(500);

  it("writes a brief, builds, saves the pack against the course and marks the unit ready", async () => {
    const handler = createUnitBuildHandler({ brief, createBuilder: () => fakeBuilder(outcome({ built: { pack, checksum: "c" } })) });
    await handler(ctx({ courseId: "c-operating-systems", unitId: "u-processes" }));
    const row = (await db.courses.get("c-operating-systems"))!;
    expect(row.course!.units.find((u) => u.id === "u-processes")).toMatchObject({ status: "ready", packId: pack.id });
    expect(row.unitIndex).toBe(2); // one unit ready, so the course is on its second
    expect(await db.packs.get(pack.id)).toMatchObject({ courseId: "c-operating-systems", unitIndex: 1 });
    expect(await db.kv.get("brief.c-operating-systems.u-processes")).toBeUndefined();
  });

  it("marks the unit failed with the reason when the build pauses, and keeps the brief for the retry", async () => {
    const handler = createUnitBuildHandler({ brief, createBuilder: () => fakeBuilder(outcome({ status: "paused", state: { sections: {}, flags: [], pauseReason: "cloud-limit" } as never })) });
    await expect(handler(ctx({ courseId: "c-operating-systems", unitId: "u-processes" }))).rejects.toThrow(/allowance/);
    const unit = (await db.courses.get("c-operating-systems"))!.course!.units.find((u) => u.id === "u-processes")!;
    expect(unit.status).toBe("failed");
    expect(unit.error).toMatch(/allowance/);
    expect((await db.kv.get("brief.c-operating-systems.u-processes"))?.value).toHaveLength(500);
  });

  it("marks a unit written from its syllabus brief as shareable content, and from the web when the learner turned that on", async () => {
    const origins: unknown[] = [];
    const capturing = { ...fakeBuilder(outcome({ built: { pack, checksum: "c" } })), start: async (req: { options: { origin?: unknown } }) => (origins.push(req.options.origin), outcome({ built: { pack, checksum: "c" } })) } as never as PackBuilder;
    await createUnitBuildHandler({ brief, createBuilder: () => capturing })(ctx({ courseId: "c-operating-systems", unitId: "u-processes" }));
    expect(origins).toEqual(["brief"]);
    expect(unitOrigin({ buildPrefs: { where: "cloud", auto: true, enrichWithWeb: true } })).toBe("web");
  });

  it("builds only the picked topics, and keys the build by the course's subject and level (topic picker, catalog)", async () => {
    await updateUnit("c-operating-systems", "u-scheduling", { topics: [{ id: "t-fcfs", title: "FCFS" }, { id: "t-rr", title: "Round robin", included: false }, { id: "t-sjf", title: "SJF", known: true }, { id: "t-mlq", title: "Multilevel queues", catalogKey: "os~mlq~beginner~en" }] });
    const row = (await db.courses.get("c-operating-systems"))!;
    await db.courses.put({ ...row, course: { ...row.course!, subject: "Operating systems", level: "intermediate" } });
    const seen: { options: Record<string, unknown> }[] = [];
    const capturing = { ...fakeBuilder(outcome({ built: { pack, checksum: "c" } })), start: async (req: { options: Record<string, unknown> }) => (seen.push(req), outcome({ built: { pack, checksum: "c" } })) } as never as PackBuilder;
    const { runTask } = await import("@/kernel/runtime");
    vi.mocked(runTask).mockResolvedValue({ status: "done", text: "x".repeat(500) } as never);
    await createUnitBuildHandler({ brief: writeBrief, createBuilder: () => capturing })(ctx({ courseId: "c-operating-systems", unitId: "u-scheduling" }));
    const prompt = JSON.stringify(vi.mocked(runTask).mock.calls.at(-1)![0]);
    expect(prompt).toContain("FCFS");
    expect(prompt).not.toContain("Round robin");
    expect(prompt).not.toContain("SJF");
    expect(seen[0]!.options).toMatchObject({ subject: "Operating systems", level: "intermediate", topics: [{ title: "FCFS" }, { title: "Multilevel queues", catalogKey: "os~mlq~beginner~en" }] });
    expect(courseSubject({ title: "OS" })).toBe("OS");
    expect(courseLevel({})).toBe("beginner");
  });

  it("resumes an unfinished build instead of starting over", async () => {
    const seen = { starts: 0, resumes: 0 };
    const handler = createUnitBuildHandler({ brief, createBuilder: () => fakeBuilder(outcome({ built: { pack, checksum: "c" } }), seen, { status: "paused" }) });
    await handler(ctx({ courseId: "c-operating-systems", unitId: "u-processes" }));
    expect(seen).toEqual({ starts: 0, resumes: 1 });
  });

  it("reports the step the saved checkpoint is at, in the card's words, and the brief when there is none", async () => {
    const labels: string[] = [];
    const reporting = (params: Record<string, unknown>) => ({ ...ctx(params), report: (p: { label?: string }) => void labels.push(p.label ?? "") }) as never;
    const first = createUnitBuildHandler({ brief, createBuilder: () => fakeBuilder(outcome({ status: "paused", state: { sections: {}, flags: [], pauseReason: "rate-limited" } as never })) });
    await expect(first(reporting({ courseId: "c-operating-systems", unitId: "u-processes" }))).rejects.toThrow();
    expect(labels[0]).toBe("Writing the study brief");
    labels.length = 0;
    await db.builds.put(savedBuild(packIdFor("c-operating-systems", "u-processes"), 2, 5));
    const again = createUnitBuildHandler({ brief, createBuilder: () => fakeBuilder(outcome({ built: { pack, checksum: "c" } })) });
    await again(reporting({ courseId: "c-operating-systems", unitId: "u-processes" }));
    expect(labels[0]).toBe("Writing sections · 2 of 5 ready");
  });

  it("does not mark a cancelled or paused build failed", async () => {
    const abort = new AbortController();
    abort.abort();
    const handler = createUnitBuildHandler({ brief, createBuilder: () => fakeBuilder(outcome({ status: "paused", state: { sections: {}, flags: [], pauseReason: "aborted" } as never })) });
    expect(await handler({ ...ctx({ courseId: "c-operating-systems", unitId: "u-processes" }), signal: abort.signal })).toBe("stopped");
    const throwing = createUnitBuildHandler({ brief: async () => Promise.reject(new DOMException("aborted", "AbortError")), createBuilder: () => null });
    expect(await throwing({ ...ctx({ courseId: "c-operating-systems", unitId: "u-scheduling" }), signal: abort.signal })).toBe("stopped");
    const units = (await db.courses.get("c-operating-systems"))!.course!.units;
    expect(units.filter((u) => u.status === "failed")).toEqual([]);
  });

  it("a cancelled build becomes Stopped with its ready count and keeps the checkpoint; a cancelled rebuild stays Ready", async () => {
    const id = packIdFor("c-operating-systems", "u-processes");
    await db.builds.put(savedBuild(id, 8, 17));
    await markUnitStopped("c-operating-systems", "u-processes");
    let unit = (await db.courses.get("c-operating-systems"))!.course!.units.find((u) => u.id === "u-processes")!;
    expect(unit).toMatchObject({ status: "stopped", readyConcepts: 8 });
    expect(await db.builds.get(id)).toBeTruthy();
    await db.packs.put({ id, courseId: "c-operating-systems", unitIndex: 1, title: "P", pack, updatedAt: 1 });
    await markUnitStopped("c-operating-systems", "u-processes");
    unit = (await db.courses.get("c-operating-systems"))!.course!.units.find((u) => u.id === "u-processes")!;
    expect(unit.status).toBe("ready");
  });

  it("saves the finished concepts as a partial pack while it builds, never over a finished pack or a fuller partial one (C16)", async () => {
    const id = packIdFor("c-operating-systems", "u-processes");
    const unit = (await db.courses.get("c-operating-systems"))!.course!.units.find((u) => u.id === "u-processes")!;
    const part = (n: number) => ({ ...pack, concepts: pack.concepts.slice(0, n), questions: [], workedExamples: [], diagrams: [], partial: { pending: [{ title: "Later" }] } });
    await savePartialPack("c-operating-systems", unit, part(2));
    await savePartialPack("c-operating-systems", unit, part(1));
    expect(((await db.packs.get(id))!.pack as typeof pack).concepts).toHaveLength(2);
    expect(((await db.packs.get(id))!.pack as typeof pack).partial).toBeTruthy();
    // The unit reads as building with something to open, not as ready.
    await db.builds.put(savedBuild(id, 2, 5));
    await markUnitStopped("c-operating-systems", "u-processes");
    expect((await db.courses.get("c-operating-systems"))!.course!.units.find((u) => u.id === "u-processes")!.status).toBe("stopped");
    const [entry] = (await readUnitStates("c-operating-systems")).filter((e) => e.unit.id === "u-processes");
    expect(entry!.view).toMatchObject({ phase: "stopped", openable: true, line: "Stopped: 2 of 5 ready" });
    // Discard takes the partial pack with it.
    await discardUnitBuild("c-operating-systems", "u-processes");
    expect(await db.packs.get(id)).toBeUndefined();
  });

  it("a finished pack that arrived from another device is never replaced by a partial one, and Discard keeps it", async () => {
    const id = packIdFor("c-operating-systems", "u-processes");
    const unit = (await db.courses.get("c-operating-systems"))!.course!.units.find((u) => u.id === "u-processes")!;
    const part = { ...pack, concepts: pack.concepts.slice(0, 1), questions: [], workedExamples: [], diagrams: [], partial: { pending: [{ title: "Later" }] } };
    await savePartialPack("c-operating-systems", unit, part);
    await db.builds.put(savedBuild(id, 1, 5));
    // Sync brings the finished pack built on the phone over this device's partial one.
    await db.packs.put({ id, courseId: "c-operating-systems", unitIndex: 1, title: "P", pack, updatedAt: 9 });
    await savePartialPack("c-operating-systems", unit, { ...part, concepts: pack.concepts });
    expect(((await db.packs.get(id))!.pack as typeof pack).partial).toBeUndefined();
    await discardUnitBuild("c-operating-systems", "u-processes");
    expect(((await db.packs.get(id))!.pack as typeof pack).concepts).toHaveLength(pack.concepts.length);
    expect((await db.courses.get("c-operating-systems"))!.course!.units.find((u) => u.id === "u-processes")!.status).toBe("ready");
  });

  it("a partial pack synced from another device opens there as stopped, not as Ready", async () => {
    const id = packIdFor("c-operating-systems", "u-processes");
    await db.packs.put({ id, courseId: "c-operating-systems", unitIndex: 1, title: "P", pack: { ...pack, concepts: pack.concepts.slice(0, 1), questions: [], workedExamples: [], diagrams: [], partial: { pending: [{ title: "Later" }] } }, updatedAt: 1 });
    await updateUnit("c-operating-systems", "u-processes", { status: "building" });
    const [entry] = (await readUnitStates("c-operating-systems")).filter((e) => e.unit.id === "u-processes");
    expect(entry!.view).toMatchObject({ phase: "stopped", openable: true });
  });

  it("a rebuild's partial pack never replaces the finished pack on the device", async () => {
    const id = packIdFor("c-operating-systems", "u-processes");
    const unit = (await db.courses.get("c-operating-systems"))!.course!.units.find((u) => u.id === "u-processes")!;
    await db.packs.put({ id, courseId: "c-operating-systems", unitIndex: 1, title: "P", pack, updatedAt: 1 });
    await savePartialPack("c-operating-systems", unit, { ...pack, concepts: pack.concepts.slice(0, 1), partial: { pending: [] } });
    expect(((await db.packs.get(id))!.pack as typeof pack).concepts).toHaveLength(pack.concepts.length);
  });

  it("saves each partial pack the builder hands out, and the finished pack clears the partial mark", async () => {
    const id = packIdFor("c-operating-systems", "u-processes");
    const partialPack = { ...pack, concepts: pack.concepts.slice(0, 1), questions: [], workedExamples: [], diagrams: [], partial: { pending: [{ title: "Later" }] } };
    const handler = createUnitBuildHandler({
      brief,
      createBuilder: (onEvent) =>
        ({ ...fakeBuilder(outcome({ built: { pack, checksum: "c" } })), start: async () => (onEvent?.({ type: "partial", pack: partialPack, ready: 1, total: 2 }), outcome({ built: { pack, checksum: "c" } })) }) as never,
    });
    await handler(ctx({ courseId: "c-operating-systems", unitId: "u-processes" }));
    expect(((await db.packs.get(id))!.pack as typeof pack).partial).toBeUndefined();
  });

  it("Discard deletes the checkpoint and brief and the unit goes back to not built", async () => {
    const id = packIdFor("c-operating-systems", "u-processes");
    await db.builds.put(savedBuild(id, 3, 9));
    await db.kv.put({ key: "brief.c-operating-systems.u-processes", value: "b", updatedAt: 1 });
    await markUnitStopped("c-operating-systems", "u-processes");
    await discardUnitBuild("c-operating-systems", "u-processes");
    expect(await db.builds.get(id)).toBeUndefined();
    expect(await db.kv.get("brief.c-operating-systems.u-processes")).toBeUndefined();
    const unit = (await db.courses.get("c-operating-systems"))!.course!.units.find((u) => u.id === "u-processes")!;
    expect(unit.status).toBe("outline");
    expect(unit.readyConcepts).toBeUndefined();
  });

  it("does nothing for a course or unit that no longer exists", async () => {
    const handler = createUnitBuildHandler({ brief, createBuilder: () => null });
    expect(await handler(ctx({ courseId: "gone", unitId: "x" }))).toBe("gone");
  });

  it("fails clearly when AI is not set up", async () => {
    const handler = createUnitBuildHandler({ brief, createBuilder: () => null });
    await expect(handler(ctx({ courseId: "c-operating-systems", unitId: "u-processes" }))).rejects.toThrow(/not set up/);
  });

  it("updateUnit keeps the course summary in step", async () => {
    await updateUnit("c-operating-systems", "u-processes", { status: "ready" });
    expect((await db.courses.get("c-operating-systems"))!.unitTitle).toBe("Scheduling");
  });
});

describe("the row a course shows on Home", () => {
  const unit = (id: string, order: number, status: "ready" | "not-built") => ({ id, title: `Unit ${order + 1}`, order, topics: [], status });
  it("points at the first unit that is not built, not at a count of built ones", () => {
    const course = { id: "c1", title: "Art", units: [unit("u1", 0, "ready"), unit("u2", 1, "not-built"), unit("u3", 2, "not-built"), unit("u4", 3, "ready")], exams: [], deps: {} } as unknown as Parameters<typeof rowFor>[0];
    const row = rowFor(course, 0);
    expect(row.unitIndex).toBe(2);
    expect(row.unitTitle).toBe("Unit 2");
    expect(row.unitCount).toBe(4);
  });
});
