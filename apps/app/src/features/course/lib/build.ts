import type { JobHandler } from "@learning-os/jobs";
import type { TaskWait } from "@learning-os/kernel";
import { BuildBusyError, BuildExistsError, buildReport, createPackBuilder, detectByKeywords, type BuildEvent, type BuildOutcome, type CheckpointStore, type PackBuilder, type SourceInput } from "@learning-os/pack-builder";
import { noConceptProvider, type ConceptOrigin, type ConceptProvider, type SubjectProfile } from "@learning-os/pack-builder";
import { topicsToBuild, type Course, type CourseKind, type Pack, type Unit } from "@learning-os/schema";
import { db } from "@/data/db";
import { loadProfiles, loadPromptSet } from "@/kernel/packBuilderData";
import { getKernel, getModelRoutes, runTask } from "@/kernel/runtime";
import { publishJobWait } from "@/jobs/waits";
import { languageName } from "@/lib/language";
import { updateUnit } from "./store";
import { buildProgress, summarizeBuild } from "./unitState";
import { cacheImages, commonsImageFinder } from "./commons";

/** Pack Builder checkpoints in the device database: a reload or a pause resumes at the last finished section, nothing is redone. */
export const dexieCheckpointStore: CheckpointStore = {
  load: (id) => db.builds.get(id),
  save: async (state) => void (await db.builds.put(state)),
  delete: async (id) => void (await db.builds.delete(id)),
  list: async () => (await db.builds.toArray()).map((s) => ({ buildId: s.buildId, title: s.options.title, status: s.status, updatedAt: s.updatedAt })).sort((a, b) => b.updatedAt - a.updatedAt),
};

/** The pack id of a unit: stable, so rebuilding a unit replaces its pack and keeps the learner's progress on it. */
export const packIdFor = (courseId: string, unitId: string): string => `${courseId}--${unitId}`.replace(/^c-/, "").slice(0, 64);

/**
 * The material a unit is built from when the learner has only given an outline. A study brief written by the cloud for the
 * unit's topics (with Google Search when the learner turned that on). It says so, so nobody mistakes it for their textbook:
 * the pack is then built from this brief, and the unit page says what it came from.
 */
export async function writeBrief(course: Course, unit: Unit, enrich: boolean, signal?: AbortSignal, onWait?: (wait: TaskWait | undefined) => void): Promise<string> {
  // Only the topics the learner picked: excluded and already known ones are not written (topic picker, MD-465).
  const topics = topicsToBuild(unit.topics).map((t) => t.title);
  const prompt =
    `Write a study brief for one unit of a university course, to be turned into lessons and practice questions.\n\n` +
    `Course: ${course.title}${course.term ? ` (${course.term})` : ""}\nUnit: ${unit.title}${unit.weeks ? ` (${unit.weeks})` : ""}\n` +
    `${topics.length ? `Topics the syllabus lists: ${topics.join("; ")}\n` : ""}` +
    `\nCover each topic: what it is, how it works, the key terms, one or two worked examples with numbers where the subject has them, and the common mistakes. ` +
    `Plain paragraphs and short lists, about 1200 to 1800 words. Be accurate; if you are unsure of something, leave it out.` +
    (course.language && course.language !== "en" ? `\n\nWrite the whole brief in ${languageName(course.language)}.` : "");
  const result = await runTask({
    kind: enrich ? "web.search" : "pack.outline",
    ...(enrich ? { searchGrounding: true } : { needs: ["long-output" as const] }),
    urgency: "background",
    queueIfOffline: false,
    signal,
    pacingGroup: packIdFor(course.id, unit.id),
    ...(onWait ? { onWait } : {}),
    system: "You are a careful subject teacher writing source material for a study pack. Never invent facts, names or numbers.",
    parts: [{ type: "text", text: prompt }],
  });
  if (result.status !== "done") throw new Error("Waiting for a connection.");
  const text = result.text.trim();
  if (text.length < 400) throw new Error("The brief for this unit came back too short to build from.");
  return text;
}

/**
 * The subject profile for a unit, from the words of its course, title, topics and brief (the keyword detector the Pack Builder
 * already has; no model call). A circuits or physics unit gets the science profile, so it asks numeric questions and checks
 * their answers by running the calculation; a law or history unit gets the humanities profile; anything with no clear match
 * keeps `general`, which asks no numeric questions. (Every unit was built as `general`, so no course had numeric questions.)
 */
export function profileForUnit(course: Course, unit: Unit, brief: string): SubjectProfile | undefined {
  const profiles = loadProfiles();
  const byId = Object.fromEntries(profiles.map((p) => [p.id, p]));
  const text = [course.title, unit.title, ...topicsToBuild(unit.topics).map((t) => t.title), brief.slice(0, 3000)].join("\n");
  // The course kind the learner picked narrows the profiles; the words of the unit choose among them.
  const kind = course.buildPrefs.kind;
  const allowed = kind ? KIND_PROFILES[kind] : undefined;
  const pool = allowed ? Object.fromEntries(Object.entries(byId).filter(([id]) => allowed.includes(id))) : byId;
  const guess = detectByKeywords(pool, text);
  return (guess ? pool[guess] : undefined) ?? (allowed ? byId[allowed[0]!] : undefined) ?? byId.general ?? profiles[0];
}

/**
 * The subject profiles each course kind may use, the first being its default: Concepts (general reading subjects, history and
 * law, medicine), Coding, Maths and science (numeric questions, answers checked by running the calculation), Languages, and
 * Hands-on skills (written like general units, with worked steps; there is no separate profile for them yet).
 */
export const KIND_PROFILES: Record<CourseKind, readonly string[]> = {
  concepts: ["general", "humanities", "medicine"],
  coding: ["programming"],
  "maths-science": ["science", "school-maths"],
  languages: ["languages"],
  "hands-on": ["general"],
};

/** Whether a unit's diagrams are drawn: the unit's own choice, else the course's; absent means auto (the visual plan decides). */
export const diagramsOn = (course: Pick<Course, "buildPrefs">, unit: Pick<Unit, "diagrams">): boolean => (unit.diagrams ?? course.buildPrefs.diagrams ?? "auto") !== "off";
/** Whether free pictures from the web are used for the course; absent means on. */
export const picturesOn = (course: Pick<Course, "buildPrefs">): boolean => course.buildPrefs.freePictures !== false;

export interface UnitBuildDeps {
  /** `onEvent` receives the builder's progress (sections finished) so the job can report it. */
  createBuilder(onEvent?: (event: BuildEvent) => void, onWait?: (wait: TaskWait | undefined) => void): PackBuilder | null;
  brief(course: Course, unit: Unit, enrich: boolean, signal?: AbortSignal, onWait?: (wait: TaskWait | undefined) => void): Promise<string>;
}

let conceptProvider: ConceptProvider = noConceptProvider;
/**
 * Where unit builds look concepts up before writing them and publish them after (the shared catalog, which plugs itself in
 * here at start-up). The default does nothing.
 */
export function setConceptProvider(provider: ConceptProvider | null): void {
  conceptProvider = provider ?? noConceptProvider;
}

/** What the course is about, in a few words: the shared catalog keys topics by it. The course title when it has none. */
export const courseSubject = (course: Pick<Course, "title" | "subject">): string => course.subject ?? course.title;
/** The learner's level for the course; absent means beginner (the catalog keys topics by it too). */
export const courseLevel = (course: Pick<Course, "level">): string => course.level ?? "beginner";
/** The unit's picked topics, with the catalog key a topic was matched to, for the concept provider. */
export const unitTopics = (unit: Pick<Unit, "topics">) => topicsToBuild(unit.topics).map((t) => ({ title: t.title, ...(t.catalogKey ? { catalogKey: t.catalogKey } : {}) }));

/**
 * Where a unit's content comes from. Today every unit is written from a study brief of its syllabus topics, with the web
 * when the learner turned that on, so it may be shared. A unit built from the learner's own sources must say `learner`.
 */
export const unitOrigin = (course: Pick<Course, "buildPrefs">): ConceptOrigin => (course.buildPrefs.enrichWithWeb ? "web" : "brief");

export const defaultUnitBuildDeps: UnitBuildDeps = {
  createBuilder(onEvent, onWait) {
    const kernel = getKernel();
    if (!kernel) return null;
    const routes = getModelRoutes();
    const modelNames = routes ? Object.fromEntries(Object.entries(routes).map(([cls, route]) => [cls, route.model])) : {};
    // Only a real provider is passed: with none, concepts are not marked as published and a later provider can still take them.
    return createPackBuilder({ kernel, prompts: loadPromptSet(), store: dexieCheckpointStore, modelNames, onEvent, onWait, images: commonsImageFinder(), ...(conceptProvider !== noConceptProvider ? { concepts: conceptProvider } : {}) });
  },
  brief: writeBrief,
};

const briefKey = (courseId: string, unitId: string) => `brief.${courseId}.${unitId}`;

/** Why a build stopped, in words for the tray. */
function pausedWhy(reason: string | undefined): string {
  switch (reason) {
    case "offline":
      return "You are offline. It carries on when you are back.";
    case "rate-limited":
      return "The cloud stayed busy. It tries again shortly.";
    case "cloud-limit":
      return "Today's cloud allowance is used up. It carries on tomorrow, or build this unit later.";
    default:
      return "The build stopped before it finished.";
  }
}

/**
 * The `unit.build` job: brief, then the Pack Builder, then the pack on this device and the unit marked ready. Every step is
 * idempotent: the brief is kept, the builder resumes from its checkpoint, saving a pack replaces the same pack id.
 */
export function createUnitBuildHandler(deps: UnitBuildDeps = defaultUnitBuildDeps): JobHandler {
  return async (ctx) => {
    const courseId = String(ctx.job.params.courseId ?? "");
    const unitId = String(ctx.job.params.unitId ?? "");
    const row = await db.courses.get(courseId);
    const course = row?.course;
    const unit = course?.units.find((u) => u.id === unitId);
    if (!course || !unit) return "gone";
    await updateUnit(courseId, unitId, { status: "building", error: undefined });
    // Partial packs are saved one after another, so an older one never lands on a newer one or on the finished pack.
    let partials: Promise<void> = Promise.resolve();
    try {
      let brief = (await db.kv.get(briefKey(courseId, unitId)))?.value as string | undefined;
      // A resumed build reports the step its checkpoint is at, with the same words and counts as the unit card.
      const saved = await db.builds.get(packIdFor(courseId, unitId));
      ctx.report(buildProgress(saved ? summarizeBuild(saved) : undefined));
      if (!brief) {
        brief = await deps.brief(course, unit, course.buildPrefs.enrichWithWeb, ctx.signal, (wait) => publishJobWait(ctx.job.id, wait));
        await db.kv.put({ key: briefKey(courseId, unitId), value: brief, updatedAt: Date.now() });
      }
      await ctx.checkpoint("brief");
      if (ctx.signal.aborted) return "stopped";

      const builder = deps.createBuilder((event) => {
        if (event.type === "checkpoint") ctx.report(buildProgress(summarizeBuild(event.state)));
        else if (event.type === "partial") partials = partials.then(() => savePartialPack(courseId, unit, event.pack)).catch(() => undefined);
      }, (wait) => publishJobWait(ctx.job.id, wait));
      if (!builder) throw new Error("AI is not set up in this build, so there is nothing to build with.");
      const profile = profileForUnit(course, unit, brief);
      if (!profile) throw new Error("No subject profile is available.");
      const packId = packIdFor(courseId, unitId);
      const sources: SourceInput[] = [{ kind: "text", id: "brief", title: `${unit.title}: study brief`, text: brief }];
      const existing = await builder.load(packId);
      const outcome: BuildOutcome =
        existing && existing.status !== "complete" && existing.status !== "complete-with-flags"
          ? await builder.resume(packId, sources, { signal: ctx.signal, retry: "failed" })
          : await builder.start({ sources, buildId: packId, signal: ctx.signal, options: { title: unit.title, packId, profile, subject: courseSubject(course), level: courseLevel(course), topics: unitTopics(unit), language: course.language ?? "en", tier: "standard", concurrency: 4, origin: unitOrigin(course), pictures: picturesOn(course), steps: { diagrams: diagramsOn(course, unit), verify: profile.verifyNumeric } } });
      publishJobWait(ctx.job.id, undefined);
      await partials;
      if (ctx.signal.aborted) return "stopped";
      if (outcome.status === "paused") throw new Error(pausedWhy(outcome.state.pauseReason));
      if (!outcome.built) throw new Error(buildReport(outcome.state).flags?.[0]?.message ?? "The build did not produce a pack.");

      ctx.report({ done: 99, total: 100, label: "Saving" });
      await savePack(courseId, unit, outcome.built.pack);
      // The unit's pictures are kept on this device, so it shows them offline (best effort, after the unit is ready).
      void cacheImages(outcome.built.pack.diagrams.filter((d) => d.format === "image").map((d) => d.content));
      await db.builds.delete(packId);
      await db.kv.delete(briefKey(courseId, unitId));
      await updateUnit(courseId, unitId, { status: "ready", packId, error: undefined, readyConcepts: undefined });
      ctx.report({ done: 100, total: 100, label: "Ready" });
      return { packId };
    } catch (error) {
      publishJobWait(ctx.job.id, undefined);
      // Another run (a second tab) already has this unit: leave its state alone.
      if (error instanceof BuildBusyError || error instanceof BuildExistsError) return "stopped";
      // Paused or cancelled: the abort is not a failure. A cancel marks the unit stopped (`markUnitStopped`); a pause leaves it to its job.
      // Partial saves still in flight land before the job ends, so a Discard right after cannot leave one behind.
      await partials;
      if (ctx.signal.aborted) return "stopped";
      const message = error instanceof Error ? error.message : "The build failed.";
      // The unit shows the reason and a retry; the job runtime retries on its own as well.
      await updateUnit(courseId, unitId, { status: "failed", error: message.slice(0, 300) });
      throw error;
    }
  };
}

/** Concepts the unit's saved checkpoint has ready, and how many its outline planned. */
async function checkpointCounts(courseId: string, unitId: string): Promise<{ ready: number; total?: number } | undefined> {
  const state = await db.builds.get(packIdFor(courseId, unitId));
  if (!state) return undefined;
  const ready = Object.values(state.sections).filter((s) => s.status === "done").length;
  return { ready, ...(state.outline.length ? { total: state.outline.length } : {}) };
}

/**
 * A unit's build was cancelled (from its card, the Jobs tray or another tab). The checkpoint is kept and the unit becomes
 * "Stopped: n of m ready" with Resume and Discard. A rebuild of a unit that already has its pack goes back to Ready: the old
 * pack is still there, and Rebuild carries on from the checkpoint.
 */
export async function markUnitStopped(courseId: string, unitId: string): Promise<void> {
  const counts = await checkpointCounts(courseId, unitId);
  const row = await db.courses.get(courseId);
  const unit = row?.course?.units.find((u) => u.id === unitId);
  if (!unit) return;
  const id = unit.packId ?? packIdFor(courseId, unitId);
  const stored = await db.packs.get(id);
  const hasPack = !!stored && !isPartialRow(stored);
  await updateUnit(courseId, unitId, hasPack ? { status: "ready", readyConcepts: undefined } : { status: "stopped", readyConcepts: counts?.ready ?? 0, error: undefined });
}

/** Throw away a stopped or failed build: its checkpoint and brief are deleted and the unit goes back to "Not built" (or Ready, when an earlier pack is on the device). */
export async function discardUnitBuild(courseId: string, unitId: string): Promise<void> {
  const packId = packIdFor(courseId, unitId);
  await db.builds.delete(packId);
  await db.kv.delete(briefKey(courseId, unitId));
  // A partial pack goes with its build; a finished pack (an earlier build, or one finished on another device) stays.
  await db.transaction("rw", db.packs, async () => {
    if (isPartialRow(await db.packs.get(packId))) await db.packs.delete(packId);
  });
  const row = await db.courses.get(courseId);
  const unit = row?.course?.units.find((u) => u.id === unitId);
  const hasPack = !!(await db.packs.get(unit?.packId ?? packId));
  await updateUnit(courseId, unitId, { status: hasPack ? "ready" : "outline", readyConcepts: undefined, error: undefined });
}

/**
 * Whether a stored pack is partial. The pack's own `partial` field is the truth: it travels with the pack when it syncs, so
 * every device agrees (a mark kept only on one device could misread a finished pack that arrived from another).
 */
export const isPartialRow = (row: { pack: unknown } | undefined): boolean => !!(row?.pack as Pack | undefined)?.partial;

async function savePack(courseId: string, unit: Unit, pack: Pack): Promise<void> {
  await db.packs.put({ id: pack.id, courseId, unitIndex: unit.order + 1, title: pack.title, pack, updatedAt: Date.now() });
}

/**
 * Save the concepts finished so far as the unit's pack, so it can be studied while the rest is written (C16). Never over a
 * finished pack (a rebuild keeps the old one until the new one is done, and one may have arrived from another device), and
 * never over a partial pack with more concepts.
 */
export async function savePartialPack(courseId: string, unit: Unit, pack: Pack): Promise<void> {
  if (!pack.partial) return;
  await db.transaction("rw", db.packs, async () => {
    const existing = await db.packs.get(pack.id);
    if (existing && !isPartialRow(existing)) return;
    const before = (existing?.pack as Pack | undefined)?.concepts?.length ?? 0;
    if (existing && before > pack.concepts.length) return;
    await db.packs.put({ id: pack.id, courseId, unitIndex: unit.order + 1, title: pack.title, pack, updatedAt: Date.now() });
  });
}
