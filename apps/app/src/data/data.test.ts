import { describe, expect, it } from "vitest";
import { LearningOsDB } from "./db";
import { daysUntil, deriveHome, pickNext } from "./home";
import { classifyIntent } from "./intent";
import { sampleCourses, seedIfEmpty } from "./seed";

const NOW = Date.UTC(2026, 10, 24);

describe("pickNext", () => {
  it("returns null with no courses", () => expect(pickNext([], NOW)).toBeNull());
  it("picks the soonest upcoming exam and counts whole days", () => {
    const next = pickNext(sampleCourses(NOW), NOW)!;
    expect(next.course.id).toBe("operating-systems");
    expect(next.daysToExam).toBe(9);
  });
  it("ignores past exams and falls back to most cards due", () => {
    const courses = sampleCourses(NOW).map((c) => ({ ...c, examAt: NOW - 1 }));
    const next = pickNext(courses, NOW)!;
    expect(next.course.id).toBe("operating-systems");
    expect(next.daysToExam).toBeUndefined();
  });
  it("daysUntil never goes negative", () => expect(daysUntil(NOW - 5, NOW)).toBe(0));
});

describe("deriveHome", () => {
  it("offers a revision quiz only when the exam is within two weeks", () => {
    const near = deriveHome(sampleCourses(NOW), [], NOW);
    expect(near.suggestions.map((s) => s.id)).toContain("revision-quiz");
    const far = deriveHome(sampleCourses(NOW).map((c) => ({ ...c, examAt: NOW + 60 * 86400000 })), [], NOW);
    expect(far.suggestions.map((s) => s.id)).not.toContain("revision-quiz");
  });
  it("lists only running or queued jobs and the extension captures", () => {
    const m = deriveHome(sampleCourses(NOW), [
      { id: "a", title: "A", route: "cloud", status: "running", progress: 0.2, updatedAt: 2 },
      { id: "b", title: "B", route: "device", status: "done", progress: 1, updatedAt: 3 },
    ], NOW, 2);
    expect(m.running.map((j) => j.id)).toEqual(["a"]);
    expect(m.suggestions.some((s) => s.id === "captures")).toBe(true);
  });
  it("shows no suggestions and no next card for a brand-new empty device", () => {
    const m = deriveHome([], [], NOW);
    expect(m.next).toBeNull();
    expect(m.suggestions).toEqual([]);
  });
});

describe("classifyIntent", () => {
  it("is null for blank input", () => expect(classifyIntent("   ")).toBeNull());
  it("detects links, commands, outlines and questions", () => {
    expect(classifyIntent("https://example.com/lecture")?.intent).toBe("import");
    expect(classifyIntent("make me a quiz on scheduling")?.intent).toBe("command");
    expect(classifyIntent("Week 1 intro\nWeek 2 processes\nWeek 3 scheduling")?.intent).toBe("syllabus");
    expect(classifyIntent("what is round robin?")?.intent).toBe("ask");
  });
});

describe("seedIfEmpty", () => {
  it("seeds once and never overwrites later changes", async () => {
    const database = new LearningOsDB("seed-test");
    expect(await seedIfEmpty(database, NOW)).toBe(true);
    await database.courses.delete("database-systems");
    expect(await seedIfEmpty(database, NOW)).toBe(false);
    expect(await database.courses.count()).toBe(2);
    await database.delete();
  });
});
