import { useSyncExternalStore } from "react";
import { buildReport, createPackBuilder, previousFromPack, type BuildOutcome, type BuildReport, type PackBuilder, type SourceInput } from "@learning-os/pack-builder";
import type { Pack } from "@learning-os/schema";
import { getKernel, getModelRoutes } from "@/ai/runtime";
import { loadProfiles, loadPromptSet } from "@/ai/packBuilderData";
import { deleteJob, indexedDbCheckpointStore, loadJob, loadSources, saveJob, saveSources, type BuilderJob } from "@/ai/buildStore";
import { getPackRepository, notifyPacksChanged } from "@/packs/store";

/*
 * Cloud builds run here, outside any screen, so a build keeps going when the teacher leaves the progress page (the spec's
 * "you can leave this page"). One run per build id at a time. The progress screen, the Library and the tab title read
 * the snapshot; a reload loses the run but not the checkpoint, and `resumeBuild` picks it up again.
 */

export interface BuildSnapshot {
  id: string;
  /** A run is in progress in this tab. */
  active: boolean;
  report: BuildReport | null;
  /** The finished pack was saved to this device as a draft. */
  draftSaved: boolean;
  /** Plain words for a failure that is not about the pipeline's own steps. */
  error: string | null;
}

export interface RunnerDeps {
  createBuilder(onCheckpoint: (report: BuildReport) => void): PackBuilder | null;
  /** Save the assembled pack on this device as a draft of the workspace. */
  saveDraft(workspaceId: string, pack: Pack): Promise<void>;
}

const idle = (id: string): BuildSnapshot => ({ id, active: false, report: null, draftSaved: false, error: null });
const snapshots = new Map<string, BuildSnapshot>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function publish(snapshot: BuildSnapshot) {
  snapshots.set(snapshot.id, snapshot);
  for (const listener of listeners) listener();
}

// useSyncExternalStore needs the same object back until something changes, so a build with no snapshot yet gets one idle
// object that is kept, not a new one on every call (a new object each time made React re-render forever).
const idles = new Map<string, BuildSnapshot>();
export const getSnapshot = (id: string): BuildSnapshot => {
  const known = snapshots.get(id);
  if (known) return known;
  let blank = idles.get(id);
  if (!blank) idles.set(id, (blank = idle(id)));
  return blank;
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Live state of one build, for a screen. */
export function useBuild(id: string): BuildSnapshot {
  return useSyncExternalStore(subscribe, () => getSnapshot(id));
}

export const isRunning = (id: string): boolean => controllers.has(id);

export async function saveDraftPack(workspaceId: string, pack: Pack): Promise<void> {
  const repo = getPackRepository();
  // Above any version already on this device, so the newest local copy is the one just built.
  const version = ((await repo.get(workspaceId, pack.id))?.version ?? 0) + 1;
  await repo.save(workspaceId, pack, { origin: "local", version });
  notifyPacksChanged();
}

const defaultDeps: RunnerDeps = {
  createBuilder(onCheckpoint) {
    const kernel = getKernel();
    if (!kernel) return null;
    const routes = getModelRoutes();
    const modelNames = routes ? Object.fromEntries(Object.entries(routes).map(([cls, route]) => [cls, route.model])) : {};
    return createPackBuilder({
      kernel,
      prompts: loadPromptSet(),
      store: indexedDbCheckpointStore,
      modelNames,
      onEvent: (event) => {
        if (event.type === "checkpoint") onCheckpoint(buildReport(event.state, modelNames));
      },
    });
  },
  saveDraft: saveDraftPack,
};
let deps = defaultDeps;

/** Tests swap the builder and the draft saving. */
export function setRunnerDeps(next: Partial<RunnerDeps> | null): void {
  deps = next ? { ...defaultDeps, ...next } : defaultDeps;
}

async function execute(job: BuilderJob, run: (builder: PackBuilder, signal: AbortSignal) => Promise<BuildOutcome>): Promise<void> {
  const id = job.id;
  if (controllers.has(id)) return;
  const builder = deps.createBuilder((report) => publish({ ...getSnapshot(id), active: true, report }));
  if (!builder) return publish({ ...idle(id), error: "Firebase is not configured, so there is no model to call." });
  const controller = new AbortController();
  controllers.set(id, controller);
  publish({ ...getSnapshot(id), active: true, error: null });
  try {
    const outcome = await run(builder, controller.signal);
    let draftSaved = false;
    if (outcome.built) {
      await deps.saveDraft(job.workspaceId, outcome.built.pack);
      draftSaved = true;
    }
    publish({ id, active: false, report: outcome.report, draftSaved, error: null });
  } catch (error) {
    publish({ ...getSnapshot(id), active: false, error: error instanceof Error && error.message ? "The build stopped. Your finished sections are kept; try again." : "The build stopped." });
  } finally {
    controllers.delete(id);
  }
}

/** Start a new cloud build. The sources and the job are saved first, so a reload can resume it. */
export async function startBuild(job: BuilderJob, sources: SourceInput[]): Promise<void> {
  const profile = loadProfiles().find((p) => p.id === job.profileId) ?? loadProfiles()[0];
  if (!profile) return publish({ ...idle(job.id), error: "No subject profile is available." });
  const saved: BuilderJob = { ...job, kind: "build", updatedAt: Date.now() };
  try {
    await saveSources(job.id, sources);
    await saveJob(saved);
  } catch {
    if (!(await loadJob(job.id).catch(() => undefined))) await deleteJob(job.id).catch(() => undefined);
    publish({ ...idle(job.id), error: "The sources couldn't be saved on this device. Free some space and try again." });
    return;
  }
  let previous: ReturnType<typeof previousFromPack> | undefined;
  try {
    const stored = await getPackRepository().get(job.workspaceId, job.id);
    // Null is a first build. A pack that is already on this device keeps its concept and question ids.
    previous = stored ? previousFromPack(stored.pack) : undefined;
  } catch (error) {
    // The job was saved above. Leaving it would let a later resume build the new sources with no previous pack.
    await deleteJob(job.id).catch(() => undefined);
    publish({ ...idle(job.id), error: "The pack already on this device couldn't be read, so the build didn't start." });
    throw error;
  }
  await execute(saved, (builder, signal) =>
    builder.start({
      sources,
      buildId: job.id,
      signal,
      options: {
        title: job.title,
        packId: job.id,
        profile,
        ...(job.subject ? { subject: job.subject } : {}),
        level: job.level,
        language: job.language,
        tier: job.tier,
        steps: job.steps,
        ...(previous ? { previous } : {}),
      },
    }),
  );
}

/** Carry on a build that stopped (paused, failed, or interrupted by a reload). Finished sections are not redone. */
export async function resumeBuild(job: BuilderJob, retry?: "failed" | string[]): Promise<void> {
  const sources = await loadSources(job.id);
  if (!sources) return publish({ ...getSnapshot(job.id), error: "The sources for this build are no longer on this device, so it can't continue. Add them again." });
  await execute(job, (builder, signal) => builder.resume(job.id, sources, { signal, retry }));
}

/** "Cancel build": stop now. What is ready stays in the checkpoint. */
export function cancelBuild(id: string): void {
  controllers.get(id)?.abort();
}

/** Forget a finished or cancelled build's snapshot (tests, and after a delete). */
export function clearSnapshot(id: string): void {
  snapshots.delete(id);
  for (const listener of listeners) listener();
}
