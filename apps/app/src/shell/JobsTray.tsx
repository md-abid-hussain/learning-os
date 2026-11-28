import type { Job } from "@learning-os/schema";
import { Layers, Pause, Play, RotateCw, X } from "lucide-react";
import { Popover } from "radix-ui";
import type { ReactNode } from "react";
import { useActiveJobs, useRecentJobs } from "@/jobs/hooks";
import { friendlyError, jobFraction, jobTitle } from "@/jobs/labels";
import { getJobs } from "@/jobs/runtime";
import { useJobWait, useNow, waitLine } from "@/jobs/waits";
import type { UnitView } from "@/features/course/lib/unitState";
import { unitKey, useUnitStates, type UnitEntry } from "@/features/course/lib/useUnitStates";

/**
 * Jobs (approved design §3): a 32 px button with a count, opening a 380 px popover under it. One row per job: its title,
 * a detail line, a 4 px bar while it runs, and Pause/Resume and Stop. Builds read the same state as their unit rows
 * (`unitState`), so the two always agree. Work runs only while a Learning OS tab is open; the footer says so.
 */

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="grid size-7 shrink-0 place-items-center rounded-[6px] text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
      {children}
    </button>
  );
}

/** "QA Engineer, writing sections 8 of 17": the course, then what the build is doing, from the unit's own state. */
function detailFor(job: Job, entry: UnitEntry | undefined, waiting: string | undefined): string {
  if (job.state === "failed") return job.error ? friendlyError(job.error) : "Didn't finish";
  if (!entry) return waiting ?? (job.state === "paused" ? "Paused" : job.state === "queued" ? "Waiting" : job.progress.label || "Running");
  const view = entry.view;
  const what = waiting ?? (view.job?.id === job.id ? view.line : job.state === "paused" ? "Paused" : "Waiting");
  // The unit's line is "Writing sections, 8 of 17 ready": lower-cased after the course name.
  return `${entry.courseTitle}, ${what.charAt(0).toLowerCase()}${what.slice(1)}`;
}

function JobRow({ job, entry }: { job: Job; entry?: UnitEntry }) {
  const jobs = getJobs();
  const own = entry?.view.job?.id === job.id ? entry.view : undefined;
  const wait = useJobWait(job.id);
  const waiting = job.state === "running" ? wait : undefined;
  const now = useNow(waiting?.until !== undefined);
  const title = entry ? entry.unit.title : jobTitle({ ...job, progress: { ...job.progress, label: "" } });
  const detail = detailFor(job, entry, waiting ? waitLine(waiting, now) : undefined);
  const pct = Math.round((own ? own.fraction : jobFraction(job)) * 100);
  return (
    <li className="flex items-center gap-2 py-3 pl-4 pr-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="truncate text-small font-medium text-ink">{title}</div>
        <div className="truncate text-caption text-ink-2" role={job.state === "running" ? "status" : undefined}>
          {detail}
        </div>
        {job.state === "running" && (
          <div role="progressbar" aria-label={title} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="mt-1 h-1 rounded-[2px] bg-surface-2">
            <div className="h-1 rounded-[2px] bg-cloud transition-[width]" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {job.state === "running" && (
          <IconButton label={`Pause ${title}`} onClick={() => void jobs.pause(job.id)}>
            <Pause aria-hidden="true" className="size-[15px]" strokeWidth={2} />
          </IconButton>
        )}
        {job.state === "paused" && (
          <IconButton label={`Resume ${title}`} onClick={() => void jobs.resume(job.id)}>
            <Play aria-hidden="true" className="size-[15px]" strokeWidth={2} />
          </IconButton>
        )}
        {job.state === "failed" && (
          <IconButton label={`Retry ${title}`} onClick={() => void jobs.retry(job.id)}>
            <RotateCw aria-hidden="true" className="size-[15px]" strokeWidth={2} />
          </IconButton>
        )}
        {(job.state === "queued" || job.state === "running" || job.state === "paused") && (
          <IconButton label={`Stop ${title}`} onClick={() => void jobs.cancel(job.id)}>
            <X aria-hidden="true" className="size-[15px]" strokeWidth={2} />
          </IconButton>
        )}
      </div>
    </li>
  );
}

/** "2 running, 1 waiting", or "Nothing running". */
export function jobsSummary(active: readonly Pick<Job, "state">[]): string {
  const running = active.filter((j) => j.state === "running").length;
  const waiting = active.filter((j) => j.state === "queued").length;
  const paused = active.filter((j) => j.state === "paused").length;
  const parts = [running && `${running} running`, waiting && `${waiting} waiting`, paused && `${paused} paused`].filter(Boolean);
  return parts.length ? parts.join(", ") : "Nothing running";
}

export function JobsTray() {
  const active = useActiveJobs() ?? [];
  const recent = useRecentJobs() ?? [];
  const units = useUnitStates();
  const byUnit = new Map((units ?? []).map((e) => [unitKey(e.courseId, e.unit.id), e]));
  const entryOf = (job: Job) => (job.kind === "unit.build" ? byUnit.get(unitKey(String(job.params.courseId ?? ""), String(job.params.unitId ?? ""))) : undefined);
  const count = active.filter((j) => j.state !== "paused").length;
  // A build that stopped with an error needs a decision (retry), so it stays in the list; finished ones are only counted.
  const failed = recent.filter((j) => j.state === "failed");
  const startOfDay = new Date().setHours(0, 0, 0, 0);
  const finishedToday = recent.filter((j) => j.state === "done" && j.updatedAt >= startOfDay).length;
  const rows = [...active, ...failed];
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={count > 0 ? `Jobs, ${count} running` : "Jobs"}
        className="inline-flex h-8 shrink-0 items-center gap-[7px] rounded-[8px] border border-line bg-surface px-2.5 text-small font-medium text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink data-[state=open]:border-ink-2 data-[state=open]:bg-surface-2"
      >
        <Layers aria-hidden="true" className="size-4 text-ink-2" strokeWidth={1.75} />
        <span>Jobs</span>
        {count > 0 && <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[9px] bg-cloud px-[5px] text-[11px] font-semibold text-white">{count}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 flex max-h-[min(560px,calc(100vh-80px))] w-[380px] max-w-[calc(100vw-16px)] flex-col rounded-[12px] border border-line bg-surface shadow-[0_12px_32px_rgb(16_17_20/.12),0_1px_3px_rgb(16_17_20/.08)] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:duration-[120ms] data-[state=closed]:duration-[120ms]"
        >
          <div className="flex items-baseline justify-between gap-3 px-4 pb-2.5 pt-3.5">
            <h2 className="text-body font-semibold text-ink">Jobs</h2>
            <span className="truncate text-caption text-ink-2">{jobsSummary(active)}</span>
          </div>
          {rows.length > 0 ? (
            <ul aria-label="Jobs" className="min-h-0 flex-1 divide-y divide-line overflow-y-auto border-t border-line">
              {rows.map((j) => (
                <JobRow key={j.id} job={j} entry={entryOf(j)} />
              ))}
            </ul>
          ) : (
            <p className="border-t border-line px-4 py-6 text-center text-small text-ink-2">Builds and imports show up here.</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line px-4 py-2.5 text-caption text-ink-2">
            <span>Finished today, {finishedToday}</span>
            <span>Keeps going while a tab is open</span>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
