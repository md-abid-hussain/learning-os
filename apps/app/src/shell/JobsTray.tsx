import type { Job } from "@learning-os/schema";
import { ChevronRight, ListChecks, Pause, Play, RotateCw, X } from "lucide-react";
import { Chip } from "@/components/ui/chip";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useActiveJobs, useRecentJobs } from "@/jobs/hooks";
import { jobFraction, jobStatusLine, jobTitle } from "@/jobs/labels";
import { getJobs } from "@/jobs/runtime";
import { useJobWait, useNow, waitLine } from "@/jobs/waits";
import type { UnitView } from "@/features/course/lib/unitState";
import { unitKey, useUnitStates } from "@/features/course/lib/useUnitStates";

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="grid size-10 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink pointer-coarse:size-11">
      {children}
    </button>
  );
}

/** A unit build's line reads from the same state as its unit card (`unitState`), so the two never disagree. */
function lineFor(job: Job, view: UnitView | undefined): string {
  if (!view) return jobStatusLine(job);
  const active = job.state === "queued" || job.state === "running" || job.state === "paused";
  if (active) return view.job?.id === job.id ? view.line : jobStatusLine(job);
  if (job.state === "cancelled") return view.phase === "stopped" ? view.line : "Stopped";
  return jobStatusLine(job);
}

function JobItem({ job, view }: { job: Job; view?: UnitView }) {
  const jobs = getJobs();
  const own = view && view.job?.id === job.id ? view : undefined;
  const pct = Math.round((own ? own.fraction : jobFraction(job)) * 100);
  // A unit build is named by its course and unit; its step is in the line below, as on the card.
  const title = view && typeof job.params.title === "string" ? job.params.title : jobTitle(job);
  const wait = useJobWait(job.id);
  const waiting = job.state === "running" ? wait : undefined;
  const now = useNow(waiting?.until !== undefined);
  return (
    <li className="flex flex-col gap-3 rounded-card border border-line p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <div className="text-body">{title}</div>
          <div className="text-small text-ink-2" role={waiting ? "status" : undefined}>
            {waiting ? `${waitLine(waiting, now)}${own?.total !== undefined ? ` · ${own.ready} of ${own.total} ready` : ""}` : lineFor(job, view)}
          </div>
        </div>
        <Chip tone={job.where === "auto" ? "neutral" : job.where}>{job.where === "cloud" ? "Cloud" : job.where === "device" ? "Device" : "Auto"}</Chip>
      </div>
      {(job.state === "running" || job.state === "paused" || job.state === "queued") && (
        <div role="progressbar" aria-label={title} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-1.5 rounded-full bg-surface-2">
          <div className="h-1.5 rounded-full bg-ink transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      )}
      <div className="flex gap-1">
        {job.state === "running" && (
          <IconButton label={`Pause ${title}`} onClick={() => void jobs.pause(job.id)}>
            <Pause aria-hidden="true" className="size-4" />
          </IconButton>
        )}
        {job.state === "paused" && (
          <IconButton label={`Resume ${title}`} onClick={() => void jobs.resume(job.id)}>
            <Play aria-hidden="true" className="size-4" />
          </IconButton>
        )}
        {(job.state === "failed" || job.state === "cancelled") && (
          <button
            type="button"
            aria-label={`${view && job.state === "cancelled" ? "Resume" : "Retry"} ${title}`}
            onClick={() => void jobs.retry(job.id)}
            className="flex h-10 items-center gap-2 rounded-full border border-line px-4 text-small text-ink hover:bg-surface-2 pointer-coarse:h-11"
          >
            <RotateCw aria-hidden="true" className="size-4" />
            {view && job.state === "cancelled" ? "Resume" : "Retry"}
          </button>
        )}
        {(job.state === "queued" || job.state === "running" || job.state === "paused") && (
          <IconButton label={`Cancel ${title}`} onClick={() => void jobs.cancel(job.id)}>
            <X aria-hidden="true" className="size-4" />
          </IconButton>
        )}
      </div>
    </li>
  );
}

/**
 * Jobs tray: a button with a live count and a sheet of background work (product-spec 3.9): what is running or waiting
 * with pause, resume, cancel and retry, then what finished in the last day. Rows come from the device database, written by
 * the jobs runtime (packages/jobs).
 */
export function JobsTray() {
  const active = useActiveJobs() ?? [];
  const recent = useRecentJobs() ?? [];
  const units = useUnitStates();
  const views = new Map((units ?? []).map((e) => [unitKey(e.courseId, e.unit.id), e.view]));
  const viewOf = (job: Job) => (job.kind === "unit.build" ? views.get(unitKey(String(job.params.courseId ?? ""), String(job.params.unitId ?? ""))) : undefined);
  const count = active.filter((j) => j.state !== "paused").length;
  // A stopped job needs a decision (retry), so it stays in view; finished ones are history and start collapsed.
  const stopped = recent.filter((j) => j.state === "failed");
  const finished = recent.filter((j) => j.state !== "failed");
  return (
    <Sheet>
      <SheetTrigger aria-label={count > 0 ? `Jobs, ${count} running` : "Jobs"} className="relative flex size-11 shrink-0 items-center justify-center gap-2.5 sm:h-10 sm:pointer-coarse:h-11 rounded-card border border-line bg-surface text-small transition-colors hover:bg-surface-2 sm:w-auto sm:px-3.5">
        <ListChecks aria-hidden="true" className="size-4 sm:hidden" />
        <span className="hidden sm:inline">Jobs</span>
        {count > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-cloud px-1.5 text-center text-caption font-medium text-paper sm:static sm:px-2">
            {count}
          </span>
        )}
      </SheetTrigger>
      <SheetContent className="overflow-y-auto overflow-x-hidden">
        <SheetTitle className="font-serif text-h3">Jobs</SheetTitle>
        <SheetDescription className="text-small text-ink-2">Runs while a Learning OS tab is open. Close it and it carries on from where it stopped next time.</SheetDescription>
        {active.length === 0 && recent.length === 0 ? (
          <div className="rounded-card border border-dashed border-line p-5 text-center text-small text-ink-2">Nothing running. Builds and imports show up here.</div>
        ) : (
          <>
            {active.length > 0 && (
              <ul aria-label="Running and waiting" className="flex flex-col gap-3">
                {active.map((j) => (
                  <JobItem key={j.id} job={j} view={viewOf(j)} />
                ))}
              </ul>
            )}
            {stopped.length > 0 && (
              <section className="flex flex-col gap-3">
                <h3 className="text-caption font-medium uppercase tracking-wide text-ink-2">Stopped</h3>
                <ul className="flex flex-col gap-3">
                  {stopped.map((j) => (
                    <JobItem key={j.id} job={j} view={viewOf(j)} />
                  ))}
                </ul>
              </section>
            )}
            {finished.length > 0 && (
              <details className="group flex flex-col gap-3">
                <summary className="flex cursor-pointer list-none items-center gap-2 pointer-coarse:min-h-11 text-caption font-medium uppercase tracking-wide text-ink-2 [&::-webkit-details-marker]:hidden">
                  <ChevronRight aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-90" />
                  Finished, last 24 h ({finished.length})
                </summary>
                <ul className="mt-3 flex flex-col gap-3">
                  {finished.map((j) => (
                    <JobItem key={j.id} job={j} view={viewOf(j)} />
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
