import { CourseSchema, type Course, type FlowBlock, type Unit } from "@learning-os/schema";
import type { Task } from "@learning-os/kernel";
import { z } from "zod";
import { isEnglish } from "@/kernel/tutor/tutorTasks";
import { baseLanguage, detectLanguage } from "@/lib/language";
import { detectExams, isExamTitle } from "./exams";

/**
 * Syllabus to course (product-spec 3.2). The model reads the text and returns a small structured draft; everything after
 * that (ids, the validated Course, the roadmap graph and its layout) is plain code, so the same draft always gives the same
 * course and a bad model answer cannot produce a broken one.
 */

const Text = z.string().trim().min(1).max(120);

export const SyllabusDraftSchema = z.object({
  term: z.string().trim().max(60).optional(),
  courses: z
    .array(
      z.object({
        title: Text,
        units: z
          .array(
            z.object({
              title: Text,
              weeks: z.string().trim().max(40).optional(),
              topics: z.array(Text).max(12).default([]),
              /** Titles of earlier units of this course this one builds on. */
              dependsOn: z.array(Text).max(6).default([]),
              weight: z.number().min(0).max(100).optional(),
            }),
          )
          .min(1)
          .max(30),
        exams: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), unitTitles: z.array(Text).min(1).max(30), label: z.string().trim().max(80).optional() })).max(6).default([]),
      }),
    )
    .min(1)
    .max(12),
});
export type SyllabusDraft = z.infer<typeof SyllabusDraftSchema>;

/** Limits that make a schema too heavy for the serving side ("too many states"): the app checks them itself after the answer. */
const HEAVY = new Set(["maxItems", "minItems", "maxLength", "minLength", "pattern", "minimum", "maximum", "format", "default", "$schema"]);

/** The JSON Schema without length, range and pattern limits: structure and field names only. The model then returns it, and `SyllabusDraftSchema` enforces every limit. */
export function lightSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(lightSchema);
  if (node && typeof node === "object") return Object.fromEntries(Object.entries(node).filter(([k]) => !HEAVY.has(k)).map(([k, v]) => [k, lightSchema(v)]));
  return node;
}

export function syllabusJsonSchema(): Record<string, unknown> {
  return lightSchema(z.toJSONSchema(SyllabusDraftSchema)) as Record<string, unknown>;
}

/** Roughly four characters to a token, as the Kernel counts when it routes. */
export const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

export function syllabusTask(text: string, today: string): Task {
  return {
    kind: "syllabus.parse",
    urgency: "interactive",
    // The on-device model reads English only: a syllabus in another language is read in the cloud.
    ...(isEnglish(detectLanguage(text)) ? {} : { needs: ["non-english" as const] }),
    schema: syllabusJsonSchema(),
    system:
      "You read a student's course syllabus or semester plan and return its structure as JSON only. " +
      "Use only what the text says: do not invent courses, units, topics or dates. If a date or a prerequisite is not stated, leave it out. " +
      "A unit is one block of teaching (a chapter, module or week range). Keep unit titles short. A midterm or final exam is not a unit: put it in \"exams\" with its date.",
    parts: [
      {
        type: "text",
        text: `Today is ${today}. Exam dates must be YYYY-MM-DD.\n\nSYLLABUS\n"""\n${text.slice(0, 40_000)}\n"""\n\nReturn {"term"?, "courses": [{"title", "units": [{"title", "weeks"?, "topics": [], "dependsOn": [titles of earlier units]}], "exams": [{"date", "unitTitles": [], "label"?}]}]}.`,
      },
    ],
  };
}

/** A short stable hash of a title, for ids when the title has no Latin letters to make a readable id from. */
function titleHash(s: string): string {
  let h = 5381;
  for (const ch of s.trim().toLowerCase()) h = ((h << 5) + h + ch.codePointAt(0)!) >>> 0;
  return h.toString(36).padStart(5, "0").slice(0, 7);
}

/**
 * A readable id part from a title: accents are folded ("Netzwerksätze" is "netzwerksatze"). A title with no Latin letters at all
 * (Hindi, Arabic, Chinese, ...) would give an empty part, and every such course would get the same id and overwrite the others,
 * so it gets a hash of the title instead.
 */
const slug = (s: string): string =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28) || `t${titleHash(s)}`;

/** Stable, unique ids from titles: the same draft always gives the same ids, a repeated title gets a number. */
function uniqueIds(titles: readonly string[], prefix: string): string[] {
  const seen = new Map<string, number>();
  return titles.map((t) => {
    const base = `${prefix}${slug(t)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  });
}

/** A term that only repeats the course title ("Intro to Python" twice) is no term. */
export const sameText = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What the review screen edits: a course with its units in order, before it is saved. */
export interface DraftCourse {
  id: string;
  title: string;
  term?: string;
  units: Unit[];
  exams: Course["exams"];
  /** Unit id to the ids it builds on (kept apart from `Unit`, which the schema does not give prerequisites). */
  deps: Record<string, string[]>;
  /** The language the course is taught in: found from the pasted text, and changed on the review screen. */
  language: string;
}

/**
 * `source` (the pasted text) and `today` let plain code find exam dates the model left out, and drop "units" that are only
 * an exam. A detected exam covers every unit; a model's exam on a date already found keeps the model's units.
 */
export function toDraftCourses(raw: SyllabusDraft, source?: { text: string; today: string }): DraftCourse[] {
  const draft: SyllabusDraft = {
    ...raw,
    courses: raw.courses.map((c) => {
      const kept = c.units.filter((u) => !isExamTitle(u.title));
      return { ...c, units: kept.length > 0 ? kept : c.units };
    }),
  };
  const found = source ? detectExams(source.text, source.today) : [];
  // The course is taught in the language the syllabus is written in, until the learner says otherwise on the review screen.
  const language = source ? detectLanguage(source.text) : "en";
  const ids = uniqueIds(draft.courses.map((c) => c.title), "c-");
  return draft.courses.map((c, ci) => {
    const unitIds = uniqueIds(c.units.map((u) => u.title), "u-");
    // A repeated title refers to its first unit.
    const byTitle = new Map<string, string>();
    c.units.forEach((u, i) => {
      if (!byTitle.has(u.title.toLowerCase())) byTitle.set(u.title.toLowerCase(), unitIds[i]!);
    });
    const units: Unit[] = c.units.map((u, i) => ({
      id: unitIds[i]!,
      title: u.title,
      order: i,
      ...(u.weeks ? { weeks: u.weeks } : {}),
      topics: u.topics.map((t, ti) => ({ id: `t${ti + 1}`, title: t })),
      status: "outline" as const,
      ...(u.weight !== undefined ? { weight: u.weight } : {}),
    }));
    const deps: Record<string, string[]> = {};
    c.units.forEach((u, i) => {
      // Only earlier units can be prerequisites, so a model that loops cannot make the roadmap loop.
      deps[unitIds[i]!] = [...new Set(u.dependsOn.flatMap((t) => (byTitle.has(t.toLowerCase()) ? [byTitle.get(t.toLowerCase())!] : [])))].filter((id) => unitIds.indexOf(id) < i);
    });
    const fromModel = c.exams.flatMap((e) => {
      const ids2 = e.unitTitles.flatMap((t) => (byTitle.has(t.toLowerCase()) ? [byTitle.get(t.toLowerCase())!] : []));
      return ids2.length > 0 ? [{ unitIds: ids2, date: e.date, ...(e.label ? { label: e.label } : {}) }] : [];
    });
    // With several courses a date in the text cannot be told apart by course, so detection fills in only for one.
    const extra = draft.courses.length === 1 ? found.filter((f) => !fromModel.some((e) => e.date === f.date)).map((f) => ({ unitIds: unitIds.slice(), date: f.date, label: f.label })) : [];
    const exams = [...fromModel, ...extra].sort((a, b) => a.date.localeCompare(b.date));
    return { id: ids[ci]!, title: c.title, ...(draft.term && !sameText(draft.term, c.title) ? { term: draft.term } : {}), units, exams, deps, language };
  });
}

/**
 * The roadmap as a `flow` block. Edges are the stated prerequisites; a unit with none follows the unit before it, so the
 * picture always reads as a path through the term. Always acyclic: edges only point forward.
 */
export function buildRoadmap(course: Pick<DraftCourse, "units" | "deps">): FlowBlock {
  const edges: FlowBlock["edges"] = [];
  course.units.forEach((u, i) => {
    const deps = course.deps[u.id] ?? [];
    if (deps.length > 0) for (const d of deps) edges.push({ from: d, to: u.id });
    else if (i > 0) edges.push({ from: course.units[i - 1]!.id, to: u.id });
  });
  return {
    type: "flow",
    layout: "dag",
    nodes: course.units.map((u) => ({ id: u.id, label: u.title, kind: "unit" as const, ...(u.weeks ? { detail: u.weeks } : {}), link: { unitId: u.id } })),
    edges,
  };
}

/** The validated Course for a draft, with its roadmap. Throws if the draft cannot be a valid course. */
export function toCourse(d: DraftCourse, now: number, buildPrefs: Course["buildPrefs"], createdFromSourceId?: string): Course {
  return CourseSchema.parse({
    id: d.id,
    title: d.title,
    ...(d.term ? { term: d.term } : {}),
    // English is the absence of a language, so an English course is stored exactly as before.
    ...(baseLanguage(d.language) !== "en" ? { language: baseLanguage(d.language) } : {}),
    units: d.units.map((u, i) => ({ ...u, order: i })),
    exams: d.exams,
    roadmap: buildRoadmap(d),
    buildPrefs,
    ...(createdFromSourceId ? { createdFromSourceId } : {}),
    createdAt: now,
    updatedAt: now,
  });
}
