import type { Course } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { groupUnits } from "@/features/study/ui/StudyUnits";
import type { PackProgress } from "@/features/study/lib/today";
import { realPrerequisites, ringOf } from "./RoadmapTrack";
import type { UnitEntry } from "./lib/useUnitStates";
import type { UnitView } from "./lib/unitState";

const unit = (id: string, order: number) => ({ id, title: id.toUpperCase(), order, topics: [], status: "outline" as const });
const course = {
  units: [unit("a", 0), unit("b", 1), unit("c", 2), unit("d", 3)],
  roadmap: { type: "flow", layout: "dag", nodes: [], edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "a", to: "d" }, { from: "c", to: "d" }] },
} as unknown as Course;

const view = (over: Partial<UnitView>): UnitView => ({ phase: "not-built", chip: "Not built", line: "Not built", ready: 0, steps: [], fraction: 0, resumable: false, openable: false, ...over });
const entry = (courseId: string, id: string, v: Partial<UnitView> = {}): UnitEntry => ({ courseId, courseTitle: courseId, course: course, unit: unit(id, 0), packId: `${courseId}--${id}`, view: view(v) });
const progress = (packId: string): PackProgress => ({ packId, title: packId, level: 0, started: false, secure: 1, total: 4, base: `/study/${packId}` });

describe("the roadmap track (C19)", () => {
  it("shows only prerequisites the syllabus stated, not the link from the unit just before", () => {
    expect(Object.fromEntries(realPrerequisites(course))).toEqual({ d: ["a"] });
  });

  it("fills the ring with build progress while building and with secure concepts once ready", () => {
    expect(ringOf(entry("c1", "a", { phase: "building", ready: 3, total: 12 }))).toBe(0.25);
    expect(ringOf(entry("c1", "a", { phase: "ready" }), { secure: 2, total: 8 })).toBe(0.25);
    expect(ringOf(entry("c1", "a", { phase: "not-built" }))).toBe(0);
  });
});

describe("Study's units, grouped by course (C10)", () => {
  it("lists every unit of a syllabus course, built or not, a sample course's packs, and packs with no course last", () => {
    const groups = groupUnits(
      [{ id: "qa", title: "QA" }, { id: "sample", title: "Sample" }, { id: "empty", title: "Empty" }],
      [entry("qa", "u1", { phase: "building" }), entry("qa", "u2")],
      [progress("qa--u1"), progress("s1"), progress("loose")],
      new Map([["s1", "sample"]]),
    );
    expect(groups.map((g) => [g.title, g.tiles.map((t) => t.key)])).toEqual([
      ["QA", ["u1", "u2"]],
      ["Sample", ["s1"]],
      ["Other units", ["loose"]],
    ]);
    expect(groups[0]!.tiles[0]!.progress?.packId).toBe("qa--u1");
  });
});
