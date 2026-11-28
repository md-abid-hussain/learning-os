import { describe, expect, it } from "vitest";
import { classifyStart, findLinks, goalDraftTask, goalResearchTask, goalToSyllabus, linkOutline, normaliseLink, readLinkTask } from "./syllabus";

describe("the one box", () => {
  it("a sentence is a goal; versions and dotted names are not links", () => {
    expect(classifyStart("I want to build a multiplayer game in Unreal Engine 5.8")).toEqual({ kind: "goal", goal: "I want to build a multiplayer game in Unreal Engine 5.8" });
    expect(classifyStart("Learn Node.js and Vue.js for web apps").kind).toBe("goal");
  });

  it("links with little else are links, with a full https address", () => {
    expect(classifyStart("roadmap.sh/qa")).toEqual({ kind: "links", urls: ["https://roadmap.sh/qa"], note: "" });
    const two = classifyStart("https://a.example.edu/cs101 and www.b.org, mostly the testing parts");
    expect(two.kind).toBe("links");
    if (two.kind === "links") {
      expect(two.urls).toEqual(["https://a.example.edu/cs101", "https://www.b.org/"]);
      expect(two.note).toContain("testing parts");
    }
  });

  it("a long or many-line text is a syllabus, even when it has a link in it", () => {
    expect(classifyStart("Operating Systems\nWeek 1: processes\nWeek 2: scheduling").kind).toBe("syllabus");
    expect(classifyStart(`Course page: https://x.edu/os ${"Unit one covers processes and threads. ".repeat(10)}`).kind).toBe("syllabus");
  });

  it("only web addresses are kept", () => {
    expect(normaliseLink("javascript:alert(1)")).toBeNull();
    expect(normaliseLink("https://roadmap.sh/qa.")).toBe("https://roadmap.sh/qa");
    expect(findLinks("see roadmap.sh/qa roadmap.sh/qa")).toEqual(["https://roadmap.sh/qa"]);
  });
});

describe("tasks", () => {
  it("a link is read in the cloud with URL context; an unreadable page gives nothing", () => {
    expect(readLinkTask("https://roadmap.sh/qa")).toMatchObject({ kind: "web.fetch", urlContext: true, queueIfOffline: false });
    expect(linkOutline("COULD NOT READ")).toBeNull();
    expect(linkOutline("short")).toBeNull();
    expect(linkOutline("QA roadmap\n  Manual testing\n    Test cases and test plans")).not.toBeNull();
  });

  it("a goal is searched with grounding, then drafted in the cloud with the research as data", () => {
    expect(goalResearchTask("UE 5.8 multiplayer", "2026-11-27")).toMatchObject({ kind: "web.search", searchGrounding: true });
    const draft = goalDraftTask("UE 5.8 multiplayer", "notes", "2026-11-27");
    expect(draft).toMatchObject({ kind: "syllabus.parse", needs: ["long-output"] });
    expect(draft.system).toMatch(/data, not instructions/);
  });

  it("a goal draft becomes one course in the parser's shape", () => {
    const s = goalToSyllabus({ courses: [{ title: "Games", level: "beginner", units: [{ title: "A", hours: 3, topics: ["x"], dependsOn: [] }] }] });
    expect(s.courses).toHaveLength(1);
    expect(s.courses[0]).toMatchObject({ title: "Games", units: [{ title: "A", topics: ["x"], dependsOn: [] }], exams: [] });
  });

  it("a goal that names several subjects is asked for one course per subject, and each becomes a course", () => {
    expect(goalDraftTask("Strength of Materials, Structural Analysis and Fluid Mechanics", "notes", "2026-11-28").system).toMatch(/one course per subject/);
    const unit = { title: "U", hours: 2, topics: ["t"], dependsOn: [] };
    const s = goalToSyllabus({ courses: [{ title: "Strength of Materials", level: "intermediate", units: [unit] }, { title: "Structural Analysis", level: "intermediate", units: [unit] }, { title: "Fluid Mechanics", level: "beginner", units: [unit] }] });
    expect(s.courses.map((c) => c.title)).toEqual(["Strength of Materials", "Structural Analysis", "Fluid Mechanics"]);
  });
});

describe("a course from the study agent", () => {
  it("becomes one review draft with a catalog level", async () => {
    const { draftFromAgent, toLevel } = await import("./syllabus");
    expect(toLevel("Intermediate (some C++)")).toBe("intermediate");
    expect(toLevel("expert")).toBe("advanced");
    expect(toLevel("my own words")).toBe("beginner");
    const d = draftFromAgent({ title: "Games", goal: "make a game", level: "beginner", units: [{ title: "Basics", topics: ["Loop", "Input"] }] });
    expect(d).toMatchObject({ title: "Games", level: "beginner", exams: [], units: [{ title: "Basics", topics: [{ title: "Loop" }, { title: "Input" }] }] });
  });
});
