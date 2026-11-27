import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import { CountUp, Reveal, ShinyText } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { useState, type ReactNode } from "react";
import { withoutModelTier } from "@/lib/modelTier";
import { useCourses, useHomeModel } from "@/data/hooks";
import type { Job } from "@learning-os/schema";
import { jobFraction, jobTitle } from "@/jobs/labels";
import { CapturesWaiting } from "@/features/capture/CapturesWaiting";
import { Omnibar } from "@/features/omnibar";
import { useTitle } from "@/lib/useTitle";
import { useSuggestions } from "./useSuggestions";
import { useAllPacks } from "@/features/study/lib/usePacks";
import { useUnitStart } from "@/features/study/lib/useUnitStart";
import { packBase } from "@/features/study/lib/paths";
import { openOmnibar } from "@/shell/omnibar";
import { SampleOffer } from "./SampleOffer";

/**
 * Home: the omnibar, then Now, Running and Suggested from the device database and the learner model. Nothing here is
 * written by hand: an empty device shows real empty states (with a sample course on request).
 */
/** Where each starter goes. Only things that exist: a feature that has not been built has no button. */
const starters = [
  { label: "Paste a syllabus", to: "/course/new" },
  { label: "Import a link", to: "/library" },
  { label: "Ask my library", to: "/library" },
  { label: "Talk to a tutor", to: "/tutor" },
];

function JobRowView({ job }: { job: Job }) {
  const pct = Math.round(jobFraction(job) * 100);
  const title = jobTitle(job);
  return (
    <div className="px-4 py-3">
      <div className="flex items-center justify-between gap-3 text-small">
        <span className="min-w-0 truncate font-medium">{job.state === "running" ? <ShinyText text={title} /> : title}</span>
        <Chip tone={job.where === "auto" ? "neutral" : job.where}>{job.where === "cloud" ? "Cloud" : job.where === "device" ? "Device" : "Auto"}</Chip>
      </div>
      <div role="progressbar" aria-label={title} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-1 rounded-full bg-surface-2">
        <div className="h-1 rounded-full" style={{ width: `${pct}%`, background: job.where === "device" ? "var(--device)" : "var(--cloud)" }} />
      </div>
    </div>
  );
}

/** A titled panel: one bordered surface, a sentence-case title, rows inside. */
function Panel({ title, children, className, labelledBy }: { title: string; children: ReactNode; className?: string; labelledBy: string }) {
  return (
    <section aria-labelledby={labelledBy} className={"overflow-hidden rounded-card border border-line bg-surface " + (className ?? "")}>
      <h2 id={labelledBy} className="border-b border-line px-4 py-2.5 text-small font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function Component() {
  useTitle();
  const model = useHomeModel();
  const suggestions = useSuggestions(model?.suggestions ?? []);
  const next = model?.next ?? null;
  const courses = useCourses();
  const [showAll, setShowAll] = useState(false);
  // The same target as the course page's button: the unit's next step, not Today's queue.
  const packs = useAllPacks();
  const nextPack = next ? (packs ?? []).find((p) => p.row.courseId === next.course.id && p.row.unitIndex === next.course.unitIndex) ?? (packs ?? []).find((p) => p.row.courseId === next.course.id) : undefined;
  const start = useUnitStart(nextPack?.pack);
  const shown = courses ? (showAll ? courses : courses.slice(0, 5)) : [];

  return (
    <Reveal className="touch-44 flex flex-col gap-8">
      <header className="flex max-w-[760px] flex-col gap-4">
        <h1 className="text-h1 font-semibold tracking-[-0.02em]">What do you want to learn?</h1>
        <Omnibar micOnPhone={false} />
        <nav aria-label="Ways to start" className="flex flex-wrap gap-2">
          {starters.map((s) => (
            <Link
              key={s.label}
              to={s.to}
              className="inline-flex h-8 items-center rounded-control border border-line bg-surface px-3 text-small text-ink-2 transition-colors hover:border-ink-2/50 hover:text-ink"
            >
              {s.label}
            </Link>
          ))}
        </nav>
      </header>

      <CapturesWaiting />

      {model === undefined ? (
        <div aria-busy="true" aria-label="Loading your courses" role="status" className="grid gap-6 min-[1100px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="h-[200px] motion-safe:animate-pulse rounded-card border border-line bg-surface-2" />
          <div className="h-[200px] motion-safe:animate-pulse rounded-card border border-line bg-surface-2" />
        </div>
      ) : (
        <div className="grid items-start gap-6 min-[1100px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-6">
            <section aria-labelledby="next-h" className="rounded-card border border-line bg-surface p-5 sm:p-6">
              {next ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 id="next-h" className="text-small font-semibold text-ink-2">
                      Up next
                    </h2>
                    {next.daysToExam !== undefined ? (
                      <Chip tone="outline">
                        Exam in <CountUp value={next.daysToExam} /> {next.daysToExam === 1 ? "day" : "days"}
                      </Chip>
                    ) : null}
                  </div>
                  <div className="text-h2 font-semibold tracking-[-0.02em]">{next.course.unitTitle}</div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-small text-ink-2">
                    <span>{withoutModelTier(next.course.title)}</span>
                    <span>
                      Unit {next.course.unitIndex} of {next.course.unitCount}
                    </span>
                    {next.course.cardsDue > 0 ? (
                      <span>
                        <CountUp value={next.course.cardsDue} /> cards due
                      </span>
                    ) : null}
                    {next.course.weakConcepts[0] ? <span>Weak: {next.course.weakConcepts[0].toLowerCase()}</span> : null}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2">
                    <Button asChild>
                      <Link to={start?.to ?? (nextPack ? packBase(nextPack.pack.id) : "/study")} aria-label={`${start?.label ?? "Open"} ${next.course.unitTitle}`}>
                        {start?.label ?? "Open"}
                      </Link>
                    </Button>
                    <Button variant="outline" asChild>
                      <Link to={`/course/${next.course.id}/tutor`}>Ask the tutor</Link>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <h2 id="next-h" className="text-h2 font-semibold tracking-[-0.02em]">
                    Start your first course
                  </h2>
                  <p className="max-w-[560px] text-small text-ink-2">Say what you want to learn, paste a syllabus or a link, and Learning OS plans the units and builds the first one.</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <Button asChild>
                      <Link to="/course/new">New course</Link>
                    </Button>
                    <SampleOffer />
                  </div>
                </div>
              )}
            </section>

            {courses && courses.length > 0 && (
              <Panel title="Your courses" labelledBy="courses-h">
                <ul className="divide-y divide-line">
                  {shown.map((c) => {
                    const title = withoutModelTier(c.title);
                    return (
                      <li key={c.id}>
                        <Link to={`/course/${c.id}`} className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2/60">
                          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-control bg-surface-2 text-small font-semibold text-ink-2">
                            {title.trim().charAt(0).toUpperCase()}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-small font-medium">{title}</span>
                            <span className="block truncate text-caption text-ink-2">
                              {c.unitCount} {c.unitCount === 1 ? "unit" : "units"}
                              {c.cardsDue > 0 ? `, ${c.cardsDue} cards due` : ""}
                            </span>
                          </span>
                          <ChevronRight aria-hidden="true" className="size-4 text-ink-2 transition-transform group-hover:translate-x-0.5" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                {courses.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAll((v) => !v)}
                    className="w-full border-t border-line px-4 py-2.5 text-left text-small font-medium text-ink-2 hover:bg-surface-2/60 hover:text-ink"
                  >
                    {showAll ? "Show fewer" : `Show all ${courses.length}`}
                  </button>
                )}
              </Panel>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-6">
            <Panel title="Running" labelledBy="running-h">
              {model.running.length === 0 ? (
                <p className="px-4 py-3 text-small text-ink-2">Nothing is building.</p>
              ) : (
                <div className="divide-y divide-line">
                  {model.running.map((j) => (
                    <JobRowView key={j.id} job={j} />
                  ))}
                  <p className="px-4 py-2.5 text-caption text-ink-2">Keeps going while Learning OS is open.</p>
                </div>
              )}
            </Panel>

            <Panel title="Suggested" labelledBy="suggested-h">
              {suggestions.length === 0 ? (
                <p className="px-4 py-3 text-small text-ink-2">
                  {next?.daysToExam !== undefined ? "Suggestions appear as you study and as the exam gets closer." : "Set an exam date on a course to get suggestions."}
                </p>
              ) : (
                <ul className="divide-y divide-line">
                  {suggestions.map((s) => (
                    <li key={s.id}>
                      <button type="button" onClick={() => openOmnibar({ text: s.text })} className="w-full px-4 py-3 text-left text-small transition-colors hover:bg-surface-2/60">
                        {s.text}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      )}
    </Reveal>
  );
}
