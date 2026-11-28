import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import type { Job } from "@learning-os/schema";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { db } from "@/data/db";
import { useCourses, useHomeModel } from "@/data/hooks";
import { CapturesWaiting } from "@/features/capture/CapturesWaiting";
import { Omnibar } from "@/features/omnibar";
import { packBase } from "@/features/study/lib/paths";
import { useAllPacks } from "@/features/study/lib/usePacks";
import { useUnitStart } from "@/features/study/lib/useUnitStart";
import { jobFraction } from "@/jobs/labels";
import { displayLocale } from "@/lib/locale";
import { withoutModelTier } from "@/lib/modelTier";
import { useTitle } from "@/lib/useTitle";
import { openOmnibar } from "@/shell/omnibar";
import { courseSummary, type CourseStatusKind } from "./courseSummary";
import { SampleOffer } from "./SampleOffer";

const dateFmt = new Intl.DateTimeFormat(displayLocale(), { day: "numeric", month: "short" });
const tone: Record<CourseStatusKind, "cloud" | "warn" | "success" | "outline"> = { building: "cloud", stopped: "warn", ready: "success", idle: "outline" };

/** "10 min", "Today", "Yesterday", then a date: short, for the Recent questions list. */
function ago(at: number, now: number): string {
  const min = Math.round((now - at) / 60_000);
  if (min < 60) return `${Math.max(1, min)} min`;
  const day = (t: number) => new Date(t).toDateString();
  if (day(at) === day(now)) return "Today";
  if (day(at) === day(now - 86_400_000)) return "Yesterday";
  return dateFmt.format(at);
}

/** A small ring for how much of a course is built (ready units out of all). */
function Ring({ fraction, kind }: { fraction: number; kind: CourseStatusKind }) {
  const c = 37.7;
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-[18px] shrink-0 -rotate-90">
      <circle cx="8" cy="8" r="6" fill="none" className="stroke-line" strokeWidth="2" />
      <circle cx="8" cy="8" r="6" fill="none" className={kind === "building" ? "stroke-cloud" : "stroke-ink"} strokeWidth="2" strokeLinecap="round" strokeDasharray={`${(fraction * c).toFixed(1)} ${c}`} />
    </svg>
  );
}

function SectionTitle({ id, children, action }: { id: string; children: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 id={id} className="text-h3 font-semibold">
        {children}
      </h2>
      {action}
    </div>
  );
}

function BuildingRow({ job }: { job: Job }) {
  const title = typeof job.params.title === "string" && job.params.title.trim() ? job.params.title.trim() : "Building a unit";
  const pct = Math.round(jobFraction(job) * 100);
  return (
    <div className="flex flex-col gap-1.5 px-3.5 py-3">
      <span className="flex justify-between gap-2.5 text-small">
        <span className="min-w-0 truncate font-medium">{title}</span>
        {job.progress.total > 0 && <span className="shrink-0 text-ink-2">{`${job.progress.done} of ${job.progress.total}`}</span>}
      </span>
      <span role="progressbar" aria-label={title} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="block h-1 rounded-full bg-surface-2">
        <span className="block h-1 rounded-full bg-cloud" style={{ width: `${pct}%` }} />
      </span>
      {job.progress.label && <span className="text-caption text-ink-2">{job.progress.label.charAt(0).toUpperCase() + job.progress.label.slice(1)}</span>}
    </div>
  );
}

/**
 * Home (design-approved.md §5): the ask box and starters, then Continue and your courses in the main column, with what is
 * building and recent questions beside them. The side column moves below on narrow widths; nothing squeezes.
 */
export function Component() {
  useTitle();
  const model = useHomeModel();
  const courses = useCourses();
  const next = model?.next ?? null;
  const packs = useAllPacks();
  const nextPack = next ? (packs ?? []).find((p) => p.row.courseId === next.course.id && p.row.unitIndex === next.course.unitIndex) ?? (packs ?? []).find((p) => p.row.courseId === next.course.id) : undefined;
  const start = useUnitStart(nextPack?.pack);
  const now = Date.now();
  const recent = useLiveQuery(async () => (await db.threads.orderBy("updatedAt").reverse().limit(12).toArray()).filter((t) => t.title).slice(0, 4), []) ?? [];

  const starters = [
    { label: "New course from a goal", to: "/course/new" },
    { label: "Add a link", to: "/library" },
    ...(next ? [{ label: `Quiz me on ${withoutModelTier(next.course.unitTitle)}`, ask: `Quiz me on ${withoutModelTier(next.course.unitTitle)}` }] : []),
    { label: "Today’s plan", to: "/study" },
  ];

  return (
    <div className="touch-44 mx-auto flex max-w-[960px] flex-col gap-7">
      <section aria-labelledby="ask-h" className="flex flex-col gap-3.5">
        <h1 id="ask-h" className="text-h1 font-semibold tracking-[-0.02em]">
          What do you want to learn?
        </h1>
        <div data-tour="ask">
          <Omnibar micOnPhone={false} />
        </div>
        <nav aria-label="Ways to start" className="flex flex-wrap gap-1.5">
          {starters.map((s) =>
            "to" in s && s.to ? (
              <Link key={s.label} to={s.to} className="inline-flex h-7 items-center whitespace-nowrap rounded-[7px] border border-line px-2.5 text-small text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink">
                {s.label}
              </Link>
            ) : (
              <button key={s.label} type="button" onClick={() => openOmnibar({ text: s.ask })} className="inline-flex h-7 items-center whitespace-nowrap rounded-[7px] border border-line px-2.5 text-small text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink">
                {s.label}
              </button>
            ),
          )}
        </nav>
      </section>

      <CapturesWaiting />

      {model === undefined ? (
        <div aria-busy="true" aria-label="Loading your courses" role="status" className="flex flex-wrap gap-6">
          <div className="h-[180px] flex-[999_1_480px] animate-pulse rounded-[12px] bg-surface-2 motion-reduce:animate-none" />
          <div className="h-[180px] flex-[1_1_260px] animate-pulse rounded-[12px] bg-surface-2 motion-reduce:animate-none" />
        </div>
      ) : (
        <div className="flex flex-wrap items-start gap-6">
          <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-6">
            <section aria-labelledby="cont-h" className="flex flex-col gap-2.5">
              <SectionTitle id="cont-h">{next ? "Continue" : "Start"}</SectionTitle>
              {next ? (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3.5 rounded-[12px] border border-line px-[18px] py-4">
                  <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1">
                    <span className="text-[16px] font-semibold leading-[22px]">{withoutModelTier(next.course.unitTitle)}</span>
                    <span className="text-small text-ink-2">
                      {[withoutModelTier(next.course.title), `unit ${next.course.unitIndex} of ${next.course.unitCount}`, next.daysToExam !== undefined ? `exam in ${next.daysToExam} ${next.daysToExam === 1 ? "day" : "days"}` : null].filter(Boolean).join(", ")}
                    </span>
                    <span className="mt-2 block h-1 rounded-full bg-surface-2">
                      <span className="block h-1 rounded-full bg-ink" style={{ width: `${Math.round((next.course.unitIndex / Math.max(1, next.course.unitCount)) * 100)}%` }} />
                    </span>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button variant="outline" asChild>
                      <Link to={`/course/${next.course.id}/tutor`}>Ask the tutor</Link>
                    </Button>
                    <Button asChild>
                      <Link to={start?.to ?? (nextPack ? packBase(nextPack.pack.id) : "/study")} aria-label={`${start?.label ?? "Open"} ${next.course.unitTitle}`}>
                        {start?.label ?? "Open"}
                      </Link>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-[12px] border border-line px-[18px] py-4">
                  <p className="min-w-0 flex-[1_1_260px] text-small text-ink-2">Say what you want to learn, or paste a syllabus or a link. Learning OS plans the units and builds the first one.</p>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <SampleOffer />
                    <Button asChild>
                      <Link to="/course/new">New course</Link>
                    </Button>
                  </div>
                </div>
              )}
            </section>

            {courses && courses.length > 0 && (
              <section aria-labelledby="courses-h" className="flex flex-col gap-2.5">
                <SectionTitle id="courses-h">Courses</SectionTitle>
                <ul className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
                  {courses.slice(0, 6).map((c) => {
                    const s = courseSummary(c, (at) => dateFmt.format(at));
                    return (
                      <li key={c.id}>
                        <Link to={`/course/${encodeURIComponent(c.id)}`} className="group flex min-h-14 items-center gap-3 py-2 pl-4 pr-3.5 transition-colors hover:bg-surface-2/60">
                          <Ring fraction={s.fraction} kind={s.kind} />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-body font-medium">{withoutModelTier(c.title)}</span>
                            <span className="truncate text-caption text-ink-2">{s.meta}</span>
                          </span>
                          <Chip tone={tone[s.kind]}>{s.status}</Chip>
                          <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-2" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>

          <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-6">
            <section aria-labelledby="run-h" className="flex flex-col gap-2.5">
              <SectionTitle id="run-h">Building</SectionTitle>
              <div className="divide-y divide-line rounded-[12px] border border-line">
                {model.running.length === 0 ? <p className="px-3.5 py-3 text-small text-ink-2">Nothing is building.</p> : model.running.map((j) => <BuildingRow key={j.id} job={j} />)}
              </div>
            </section>

            <section aria-labelledby="recent-h" className="flex flex-col gap-2.5">
              <SectionTitle id="recent-h">Recent questions</SectionTitle>
              <ul className="rounded-[12px] border border-line py-1">
                {recent.length === 0 ? (
                  <li className="px-3.5 py-2 text-small text-ink-2">Questions you ask show up here.</li>
                ) : (
                  recent.map((t) => (
                    <li key={t.id}>
                      <Link
                        to={t.courseId && (!t.surface || t.surface === "tutor") ? `/course/${encodeURIComponent(t.courseId)}/tutor` : "/library"}
                        className="flex items-baseline gap-2.5 px-3.5 py-2 text-small hover:bg-surface-2/60"
                      >
                        <span className="min-w-0 flex-1 truncate">{t.title}</span>
                        <span className="shrink-0 text-caption text-ink-2">{ago(t.updatedAt, now)}</span>
                      </Link>
                    </li>
                  ))
                )}
              </ul>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
