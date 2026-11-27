import type { JobHandler } from "@learning-os/jobs";
import type { TaskWait } from "@learning-os/kernel";
import { BuildBusyError, BuildExistsError, buildReport, createPackBuilder, detectByKeywords, type BuildEvent, type BuildOutcome, type CheckpointStore, type PackBuilder, type SourceInput } from "@learning-os/pack-builder";
import type { SubjectProfile } from "@learning-os/pack-builder";
import type { Course, Pack, Unit } from "@learning-os/schema";
import { db } from "@/data/db";
import { loadProfiles, loadPromptSet } from "@/kernel/packBuilderData";
import { getKernel, getModelRoutes, runTask } from "@/kernel/runtime";
import { publishJobWait } from "@/jobs/waits";
import { languageName } from "@/lib/language";
import { updateUnit } from "./store";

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
export async function writeBrief(course: Course, unit: Unit, enrich: boolean, signal?: AbortSignal): Promise<string> {
  const topics = unit.topics.map((t) => t.title);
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
  const text = [course.title, unit.title, ...unit.topics.map((t) => t.title), brief.slice(0, 3000)].join("\n");
  const guess = detectByKeywords(byId, text);
  return (guess ? byId[guess] : undefined) ?? byId.general ?? profiles[0];
}

export interface UnitBuildDeps {
  /** `onEvent` receives the builder's progress (sections finished) so the job can report it. */
  createBuilder(onEvent?: (event: BuildEvent) => void, onWait?: (wait: TaskWait | undefined) => void): PackBuilder | null;
  brief(course: Course, unit: Unit, enrich: boolean, signal?: AbortSignal): Promise<string>;
}

export const defaultUnitBuildDeps: UnitBuildDeps = {
  createBuilder(onEvent, onWait) {
    const kernel = getKernel();
    if (!kernel) return null;
    const routes = getModelRoutes();
    const modelNames = routes ? Object.fromEntries(Object.entries(routes).map(([cls, route]) => [cls, route.model])) : {};
    return createPackBuilder({ kernel, prompts: loadPromptSet(), store: dexieCheckpointStore, modelNames, onEvent, onWait });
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
    try {
      let brief = (await db.kv.get(briefKey(courseId, unitId)))?.value as string | undefined;
      // A retry after a pause (the cloud was busy) keeps the brief and the builder's checkpoint: say it picks up, not that it starts over.
      ctx.report(brief ? { done: 1, total: 4, label: "picking up where it stopped" } : { done: 0, total: 4, label: "writing the study brief" });
      if (!brief) {
        brief = await deps.brief(course, unit, course.buildPrefs.enrichWithWeb, ctx.signal);
        await db.kv.put({ key: briefKey(courseId, unitId), value: brief, updatedAt: Date.now() });
      }
      await ctx.checkpoint("brief");
      if (ctx.signal.aborted) return "stopped";

      const builder = deps.createBuilder((event) => {
        if (event.type === "section") ctx.report({ done: 1 + Math.round((2 * event.done) / Math.max(1, event.total)), total: 4, label: `${event.done} of ${event.total} sections` });
        else if (event.type === "step" && event.status === "running") ctx.report({ done: event.step === "outline" ? 1 : event.step === "diagrams" ? 3 : 1, total: 4, label: `${event.step === "outline" ? "planning the unit" : event.step === "sections" ? "writing sections" : event.step === "diagrams" ? "drawing diagrams" : event.step}` });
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
          : await builder.start({ sources, buildId: packId, signal: ctx.signal, options: { title: unit.title, packId, profile, subject: course.title, level: "University", language: course.language ?? "en", tier: "standard", steps: { diagrams: true, verify: profile.verifyNumeric } } });
      publishJobWait(ctx.job.id, undefined);
      if (ctx.signal.aborted) return "stopped";
      if (outcome.status === "paused") throw new Error(pausedWhy(outcome.state.pauseReason));
      if (!outcome.built) throw new Error(buildReport(outcome.state).flags?.[0]?.message ?? "The build did not produce a pack.");

      ctx.report({ done: 3, total: 4, label: "saving" });
      await savePack(courseId, unit, outcome.built.pack);
      await db.builds.delete(packId);
      await db.kv.delete(briefKey(courseId, unitId));
      await updateUnit(courseId, unitId, { status: "ready", packId, error: undefined });
      ctx.report({ done: 4, total: 4 });
      return { packId };
    } catch (error) {
      publishJobWait(ctx.job.id, undefined);
      // Another run (a second tab) already has this unit: leave its state alone.
      if (error instanceof BuildBusyError || error instanceof BuildExistsError) return "stopped";
      const message = error instanceof Error ? error.message : "The build failed.";
      // The unit shows the reason and a retry; the job runtime retries on its own as well.
      await updateUnit(courseId, unitId, { status: "failed", error: message.slice(0, 300) });
      throw error;
    }
  };
}

async function savePack(courseId: string, unit: Unit, pack: Pack): Promise<void> {
  await db.packs.put({ id: pack.id, courseId, unitIndex: unit.order + 1, title: pack.title, pack, updatedAt: Date.now() });
}
