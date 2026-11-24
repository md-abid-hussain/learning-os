import { describe, expect, it } from "vitest";
import { classifyIntent } from "@/data/intent";
import type { CourseRow } from "@/data/db";
import { askTask, courseContext, importTask, IntentReplySchema, intentTask, suggestTask, SUGGESTIONS_SCHEMA } from "./engine";

const course = (over: Partial<CourseRow> = {}): CourseRow => ({ id: "os", title: "Operating Systems", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "Scheduling", cardsDue: 0, weakConcepts: [], updatedAt: 1, ...over });

describe("rules-first intent", () => {
  it("is confident about questions, links, commands and outlines", () => {
    expect(classifyIntent("What is round robin")).toMatchObject({ intent: "ask", confident: true });
    expect(classifyIntent("round robin?")).toMatchObject({ intent: "ask", confident: true });
    expect(classifyIntent("https://example.com/a")).toMatchObject({ intent: "import", confident: true });
    expect(classifyIntent("make me a quiz on trees")).toMatchObject({ intent: "command", confident: true });
  });
  it("is unsure about bare phrases, which go to the device model", () => {
    expect(classifyIntent("round robin quantum size")).toMatchObject({ intent: "ask", confident: false });
  });
});

describe("tasks", () => {
  it("puts the learner's real courses into the answer prompt", () => {
    const task = askTask("why is the sky blue", [course()]);
    expect(task.kind).toBe("tutor.turn");
    expect(task.system).toContain("Operating Systems");
    expect(courseContext([])).toContain("not added a course");
  });
  it("marks a make-something request so the answer does it", () => {
    expect(askTask("make a quiz", [], true).system).toContain("asked you to make something");
  });
  it("reads a link with URL context and adds the scheme", () => {
    const task = importTask("www.example.com/x");
    expect(task.urlContext).toBe(true);
    expect(JSON.stringify(task.parts)).toContain("https://www.example.com/x");
  });
  it("classifies on the device only, with a constrained reply", () => {
    const task = intentTask("round robin quantum size");
    expect(task.privacy).toBe("device-only");
    expect(task.maxOutputTokens).toBe(16);
    expect(IntentReplySchema.safeParse({ intent: "ask" }).success).toBe(true);
    expect(IntentReplySchema.safeParse({ intent: "poem" }).success).toBe(false);
  });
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
