import { describe, expect, it } from "vitest";
import { frontDoor, looksLikeOutline } from "@/data/intent";
import type { CourseRow } from "@/data/db";
import { suggestTask, SUGGESTIONS_SCHEMA } from "./engine";

const course = (over: Partial<CourseRow> = {}): CourseRow => ({ id: "os", title: "Operating Systems", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "Scheduling", cardsDue: 0, weakConcepts: [], updatedAt: 1, ...over });

describe("front door", () => {
  it("decides only what needs no model: a bare link and a long outline", () => {
    expect(frontDoor("https://example.com/a")).toEqual({ kind: "link", url: "https://example.com/a" });
    expect(frontDoor("roadmap.sh/qa")).toEqual({ kind: "link", url: "https://roadmap.sh/qa" });
    expect(frontDoor("Week 1 intro\nWeek 2 processes\nWeek 3 scheduling")).toEqual({ kind: "outline" });
    expect(frontDoor("   ")).toBeNull();
  });
  it("sends everything else to the agent, including commands and links inside a sentence", () => {
    for (const text of ["what have I added?", "quiz me on unit 2 of QA", "add roadmap.sh/qa", "make me a plan for the week", "round robin quantum size", "e.g. this"]) expect(frontDoor(text)).toEqual({ kind: "agent" });
  });
  it("counts six long lines as an outline", () => {
    expect(looksLikeOutline(Array.from({ length: 6 }, (_, i) => `Topic ${String.fromCharCode(65 + i)}: ${"x".repeat(60)}`).join("\n"))).toBe(true);
  });
});

describe("suggestions", () => {
  it("asks for suggestions from the courses' real data, on the device, in the background", () => {
    const now = Date.UTC(2026, 10, 24);
    const task = suggestTask([course({ examAt: now + 9 * 86_400_000, cardsDue: 5 })], now, { os: ["Round robin", "FCFS"] });
    expect(task.urgency).toBe("background");
    expect(task.privacy).toBe("device-only");
    expect(JSON.stringify(task.parts)).toContain("exam in 9 days");
    expect(JSON.stringify(task.parts)).toContain("Round robin");
    expect(SUGGESTIONS_SCHEMA.safeParse({ suggestions: [] }).success).toBe(false);
  });
});
