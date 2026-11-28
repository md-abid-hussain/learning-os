import type { BuildState, StepId } from "@learning-os/pack-builder";
import type { Job, Unit } from "@learning-os/schema";
import { friendlyError } from "@/jobs/labels";
import type { BuildStep } from "./steps";

/**
 * One answer to "what is this unit doing?", for the unit card, the Jobs tray and Study (C18, S5, S6). It is derived only
 * from what is saved: the unit, the Pack Builder's checkpoint (`db.builds`), the unit's latest build job and whether a pack
 * is on the device. A reload, or another tab, reads the same rows and so shows the same step and the same counts.
 */

/** The checkpoint, reduced to what the screens show. */
export interface BuildSummary {
  buildId: string;
  status: BuildState["status"];
  pauseReason?: BuildState["pauseReason"];
  /** Concepts whose section is written. */
  ready: number;
  /** Concepts the outline planned; undefined until the outline is done. */
  total?: number;
  /** The step running, paused or next to run; undefined when every step is done. */
  step?: StepId;
  /** Steps this build skips (diagrams switched off, no numeric checks). */
  skipped: StepId[];
  updatedAt: number;
}

export function summarizeBuild(state: BuildState): BuildSummary {
  const order: StepId[] = ["outline", "sections", "diagrams", "verify", "assemble"];
  const step = order.find((id) => state.steps[id]?.status !== "done" && state.steps[id]?.status !== "skipped");
  const outlined = state.steps.outline?.status === "done" && state.outline.length > 0;
  return {
    buildId: state.buildId,
    status: state.status,
    ...(state.pauseReason ? { pauseReason: state.pauseReason } : {}),
    ready: Object.values(state.sections).filter((s) => s.status === "done").length,
    ...(outlined ? { total: state.outline.length } : {}),
    ...(step ? { step } : {}),
    // A step is skipped when the loop reaches it, so read the build's options too: the list of steps is known from the start.
    skipped: order.filter((id) => state.steps[id]?.status === "skipped" || (id === "diagrams" && (!state.options?.steps?.diagrams || state.options.profile?.diagrams === "none")) || (id === "verify" && (!state.options?.steps?.verify || state.options.profile?.verifyNumeric === false))),
    updatedAt: state.updatedAt,
  };
}

export type UnitPhase = "not-built" | "waiting" | "building" | "paused" | "stopped" | "failed" | "ready";

export interface UnitView {
  phase: UnitPhase;
  /** Short label for a chip: "Building", "Stopped". */
  chip: string;
  /** One line under the title: "Writing sections · 7 of 17 ready", "Stopped: 8 of 17 ready". */
  line: string;
  ready: number;
  total?: number;
  /** The named steps, while a build is waiting, running, paused or stopped part way. Empty otherwise. */
  steps: BuildStep[];
  /** 0 to 1, for a progress bar. */
  fraction: number;
  /** The active build job, when there is one (the tray's pause and cancel act on it). */
  job?: Job;
  /** Why it failed, in plain words. */
  error?: string;
  /** An unfinished build is saved (Resume carries on from it; Discard deletes it). */
  resumable: boolean;
  /** The finished concepts are saved as a partial pack and can be studied now (C16). */
  openable: boolean;
}

export interface UnitStateInput {
  unit: Pick<Unit, "status" | "error" | "readyConcepts">;
  /** The unit's checkpoint, when one is saved. */
  build?: BuildSummary;
  /** The unit's build jobs (any state); the active one wins, else the newest. */
  jobs?: readonly Job[];
  /** A complete pack for this unit is on the device. */
  hasPack: boolean;
  /** A partial pack (the concepts finished so far) is on the device. */
  hasPartial?: boolean;
}

const ACTIVE: readonly Job["state"][] = ["queued", "running", "paused"];

const STEP_UI: { id: BuildStep["id"]; label: string; from: StepId | "brief" }[] = [
  { id: "brief", label: "Study brief", from: "brief" },
  { id: "outline", label: "Outline", from: "outline" },
  { id: "sections", label: "Sections", from: "sections" },
  { id: "diagrams", label: "Diagrams", from: "diagrams" },
  { id: "checks", label: "Checking answers", from: "verify" },
  { id: "saving", label: "Saving", from: "assemble" },
];

const DOING: Record<BuildStep["id"], string> = {
  brief: "Writing the study brief",
  outline: "Planning the unit",
  sections: "Writing sections",
  diagrams: "Drawing diagrams",
  checks: "Checking answers",
  saving: "Saving",
};

/** The steps of a build with done, current and still to do. Before any checkpoint the brief is the current step. */
export function stepsOf(build: BuildSummary | undefined): BuildStep[] {
  // Answer checks run only for some subjects: until the checkpoint says they will, they are not listed (no step that appears and goes).
  const shown = STEP_UI.filter((s) => s.from === "brief" || (s.from === "verify" ? !!build && !build.skipped.includes("verify") : !build?.skipped.includes(s.from)));
  const at = !build ? 0 : build.step ? shown.findIndex((s) => s.from === build.step) : shown.length - 1;
  return shown.map((s, i) => ({
    id: s.id,
    label: s.label,
    state: i < at ? "done" : i === at ? "current" : "todo",
    ...(s.id === "sections" && build?.total !== undefined && i <= at ? { detail: `${build.ready} of ${build.total}` } : {}),
  }));
}

function fractionOf(steps: BuildStep[], build: BuildSummary | undefined): number {
  if (steps.length === 0) return 0;
  // Sections are most of the work: they count for half the bar, the other steps share the rest.
  const weight = (id: BuildStep["id"]) => (id === "sections" ? steps.length - 1 : 1);
  const all = steps.reduce((n, s) => n + weight(s.id), 0);
  let done = 0;
  for (const s of steps) {
    if (s.state === "done") done += weight(s.id);
    else if (s.state === "current" && s.id === "sections" && build?.total) done += weight(s.id) * Math.min(1, build.ready / build.total);
  }
  return Math.min(1, done / all);
}

const counted = (ready: number, total: number | undefined) => (total !== undefined ? `${ready} of ${total} ready` : ready > 0 ? `${ready} ready` : "");

/** What a running build job reports (Home and the tray's bar read it): the same step words and counts as the unit card. */
export function buildProgress(build: BuildSummary | undefined): { done: number; total: number; label: string } {
  const steps = stepsOf(build);
  const current = steps.find((s) => s.state === "current");
  return { done: Math.round(fractionOf(steps, build) * 100), total: 100, label: [current ? DOING[current.id] : "Saving", counted(build?.ready ?? 0, build?.total)].filter(Boolean).join(" · ") };
}

/** The unit's latest build job: an active one if there is one, else the most recently changed. */
export function latestJob(jobs: readonly Job[] | undefined): Job | undefined {
  const list = [...(jobs ?? [])];
  return list.find((j) => ACTIVE.includes(j.state)) ?? list.sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

export function unitState({ unit, build, jobs, hasPack, hasPartial = false }: UnitStateInput): UnitView {
  const job = latestJob(jobs);
  const active = job && ACTIVE.includes(job.state) ? job : undefined;
  // A finished build deletes its checkpoint; one that is still saved is unfinished work.
  const unfinished = build && build.status !== "complete" && build.status !== "complete-with-flags" ? build : undefined;
  const ready = unfinished?.ready ?? unit.readyConcepts ?? 0;
  const total = unfinished?.total;
  const count = counted(ready, total);
  const base = { ready, ...(total !== undefined ? { total } : {}), resumable: !!unfinished, openable: hasPartial && !hasPack };

  if (active) {
    const steps = stepsOf(unfinished);
    const current = steps.find((s) => s.state === "current");
    const fraction = fractionOf(steps, unfinished);
    if (active.state === "paused") return { ...base, phase: "paused", chip: "Paused", line: ["Paused", count].filter(Boolean).join(" · "), steps, fraction, job: active };
    if (active.state === "queued") {
      const line = active.error ? `Trying again soon: ${friendlyError(active.error)}` : unfinished ? ["Waiting to carry on", count].filter(Boolean).join(" · ") : "Waiting to build";
      return { ...base, phase: "waiting", chip: "Waiting", line, steps, fraction, job: active };
    }
    const doing = current ? DOING[current.id] : "Building";
    return { ...base, phase: "building", chip: "Building", line: [doing, count].filter(Boolean).join(" · "), steps, fraction, job: active };
  }

  if (hasPack && unit.status !== "stopped") return { ...base, ready: 0, resumable: false, phase: "ready", chip: "Ready", line: "Ready", steps: [], fraction: 1 };

  if (unit.status === "failed" || (job?.state === "failed" && unit.status !== "stopped")) {
    const error = friendlyError(unit.error ?? job?.error ?? "");
    return { ...base, phase: "failed", chip: "Didn't finish", line: count ? `Didn't finish · ${count}` : "Didn't finish", steps: [], fraction: 0, error };
  }

  // Cancelled, or left "building" by a tab that closed without a job to carry it on: what it finished is kept.
  // (A cancelled job alone does not make it stopped: after Discard the unit is "outline" again and reads as not built.)
  if (unit.status === "stopped" || unit.status === "building" || unit.status === "queued" || unfinished) {
    const line = count ? `Stopped: ${count}` : "Stopped before anything was ready";
    return { ...base, phase: "stopped", chip: "Stopped", line, steps: unfinished ? stepsOf(unfinished) : [], fraction: fractionOf(unfinished ? stepsOf(unfinished) : [], unfinished) };
  }

  // A unit marked ready whose pack is not on this device (synced from elsewhere, or removed) has to be built here.
  return { ...base, phase: "not-built", chip: "Not built", line: "Not built", steps: [], fraction: 0 };
}
