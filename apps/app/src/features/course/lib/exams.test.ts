import { describe, expect, it } from "vitest";
import { detectExams, isExamTitle } from "./exams";
import { toDraftCourses } from "./syllabus";

const today = "2026-11-25";

describe("detectExams", () => {
  it("reads 'Final exam 12 December' and gives the next such date", () => {
    expect(detectExams("Week 1: Intro\nFinal exam 12 December", today)).toEqual([{ date: "2026-12-12", label: "Final exam" }]);
  });
  it("reads month-first, ordinal, ISO and explicit-year forms, sorted", () => {
    const text = "Final Exam: Dec 12, 2026\nMidterm - March 3rd\nExam on 2027-01-20";
    expect(detectExams(text, today)).toEqual([
      { date: "2026-12-12", label: "Final exam" },
      { date: "2027-01-20", label: "Exam" },
      { date: "2027-03-03", label: "Midterm" },
    ]);
  });
  it("ignores dates on lines that are not about an exam, and impossible dates", () => {
    expect(detectExams("Week 3 starts 4 October\nExam 31 February", today)).toEqual([]);
  });
  it("lists a date once", () => {
    expect(detectExams("Midterm 5 May 2027\nExam 5 May 2027", today)).toHaveLength(1);
  });
});

describe("isExamTitle", () => {
  it.each(["Midterm", "Final", "Final exam", "Midterm review", "Exams"])("%s is an exam", (t) => expect(isExamTitle(t)).toBe(true));
  it.each(["Midterm topics in calculus", "Functions", "Final value theorem"])("%s is a unit", (t) => expect(isExamTitle(t)).toBe(false));
});

describe("toDraftCourses term", () => {
  it("drops a term that repeats the course title", () => {
    const d = { term: "intro to python", courses: [{ title: "Intro to Python", units: [{ title: "Basics", topics: [], dependsOn: [] }], exams: [] }] };
    expect(toDraftCourses(d)[0]).not.toHaveProperty("term");
  });
});

describe("toDraftCourses with the source text", () => {
  const draft = { courses: [{ title: "Intro to Python", units: [{ title: "Basics", topics: [], dependsOn: [] }, { title: "Midterm", topics: [], dependsOn: [] }, { title: "Final", topics: [], dependsOn: [] }], exams: [] }] };
  it("drops exam-only units and adds the exam date to every remaining unit", () => {
    const [c] = toDraftCourses(draft, { text: "Final exam 12 December", today });
    expect(c!.units.map((u) => u.title)).toEqual(["Basics"]);
    expect(c!.exams).toEqual([{ unitIds: ["u-basics"], date: "2026-12-12", label: "Final exam" }]);
  });
  it("without source text leaves exams to the model", () => {
    expect(toDraftCourses(draft)[0]!.exams).toEqual([]);
  });
});
