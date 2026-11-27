import { Link } from "react-router";
import { AuroraBackdrop, CountUp, GradientText, Reveal, ShinyText, SpotlightCard } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { useState } from "react";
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
    <div>
      <div className="flex items-center justify-between gap-4 text-body leading-6">
        {job.state === "running" ? <ShinyText text={title} /> : <span>{title}</span>}
        <Chip tone={job.where === "auto" ? "neutral" : job.where} className="py-0.5">
          {job.where === "cloud" ? "Cloud" : job.where === "device" ? "Device" : "Auto"}
        </Chip>
      </div>
      <div role="progressbar" aria-label={title} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="mt-3 h-1.5 rounded-full bg-surface-2">
        <div className="h-1.5 rounded-full" style={{ width: `${pct}%`, background: job.where === "device" ? "var(--device)" : "var(--signal)" }} />
      </div>
    </div>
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

  return (
    <div className="touch-44 relative flex flex-col gap-7 sm:gap-8">
      <AuroraBackdrop className="absolute inset-x-0 -top-10 -z-10 h-80" />
      <Reveal as="header">
        <h1 className="max-w-[900px] font-serif text-h2 sm:text-h1">
          What are we <GradientText>learning</GradientText> today?
        </h1>
      </Reveal>

      <Reveal index={1} className="max-w-[960px]">
        <Omnibar micOnPhone={false} />
      </Reveal>

      <Reveal index={2} className="flex flex-wrap gap-2.5">
        {starters.map((s) => (
          <Link
            key={s.label}
            to={s.to}
            className="inline-flex h-10 items-center rounded-full border border-line bg-surface px-3.5 text-small font-medium transition-colors hover:bg-surface-2"
          >
            {s.label}
          </Link>
        ))}
      </Reveal>

      <CapturesWaiting />

      {model === undefined ? (
        <div aria-busy="true" aria-label="Loading your courses" role="status" className="mt-2 grid gap-4 sm:grid-cols-2 sm:gap-6 min-[1100px]:grid-cols-[1.2fr_1fr_1fr]">
          <div className="h-[220px] motion-safe:animate-pulse rounded-card border border-line bg-surface-2 sm:col-span-2 min-[1100px]:col-span-1" />
          <div className="h-[136px] motion-safe:animate-pulse rounded-card border border-line bg-surface-2" />
          <div className="h-[136px] motion-safe:animate-pulse rounded-card border border-line bg-surface-2" />
        </div>
      ) : (
        <div className="mt-2 grid gap-4 sm:grid-cols-2 sm:gap-6 min-[1100px]:grid-cols-[1.2fr_1fr_1fr]">
          <Reveal index={3} className="sm:col-span-2 min-[1100px]:col-span-1">
            <SpotlightCard className="flex h-full flex-col gap-3">
              {next ? (
                <>
                  <div className="text-small tracking-[0.04em] text-ink-2">
                    UP NEXT
                    {next.daysToExam !== undefined ? (
                      <>
                        {" "}· EXAM IN <CountUp value={next.daysToExam} /> {next.daysToExam === 1 ? "DAY" : "DAYS"}
                      </>
                    ) : null}
                  </div>
                  <div className="font-serif text-[34px] leading-[38px]">{next.course.unitTitle}</div>
                  <div className="text-body text-ink-2">
                    {next.course.title} · Unit {next.course.unitIndex} of {next.course.unitCount}
                  </div>
                  {next.course.cardsDue > 0 || next.course.weakConcepts[0] ? (
                  <div className="flex flex-wrap gap-2.5">
                    {next.course.cardsDue > 0 ? (
                      <Chip>
                        <CountUp value={next.course.cardsDue} />
                        <span>cards due</span>
                      </Chip>
                    ) : null}
                    {next.course.weakConcepts[0] ? <Chip>Weak: {next.course.weakConcepts[0].toLowerCase()}</Chip> : null}
                  </div>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-3">
                    <Button asChild>
                      <Link to={start?.to ?? (nextPack ? packBase(nextPack.pack.id) : "/study")} aria-label={`${start?.label ?? "Open"} ${next.course.unitTitle}`}>{start?.label ?? "Open"}</Link>
                    </Button>
                    <Button variant="outline" asChild>
                      <Link to={`/course/${next.course.id}/tutor`}>Ask the tutor</Link>
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-small tracking-[0.04em] text-ink-2">GET STARTED</div>
                  <div className="font-serif text-[34px] leading-[38px]">Add your first course</div>
                  <div className="text-body text-ink-2">Paste a syllabus above and Learning OS builds the outline, the roadmap and the first unit.</div>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <Button asChild>
                      <Link to="/course/new">New course</Link>
                    </Button>
                    <SampleOffer />
                  </div>
                </>
              )}
            </SpotlightCard>
          </Reveal>

          <Reveal index={4}>
            <SpotlightCard className={"flex h-full flex-col gap-5" + (model.running.length > 0 ? " min-h-[220px]" : "")}>
              <div className="text-small tracking-[0.04em] text-ink-2">RUNNING</div>
              {model.running.length === 0 ? (
                <p className="text-ink-2">Nothing running.</p>
              ) : (
                model.running.map((j) => <JobRowView key={j.id} job={j} />)
              )}
              {model.running.length > 0 ? <div className="mt-auto text-small text-ink-2">Keeps going while Learning OS is open.</div> : null}
            </SpotlightCard>
          </Reveal>

          <Reveal index={5}>
            <SpotlightCard className={"flex h-full flex-col gap-3" + (suggestions.length > 0 ? " min-h-[220px]" : "")}>
              <div className="text-small tracking-[0.04em] text-ink-2">SUGGESTED FOR YOU</div>
              {suggestions.length === 0 ? (
                <p className="text-ink-2">{next?.daysToExam !== undefined ? "Nothing yet. Suggestions appear as you study and as the exam gets closer." : "Nothing yet. Set an exam date on a course to get suggestions."}</p>
              ) : (
                suggestions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => openOmnibar({ text: s.text })}
                    className="rounded-[10px] bg-paper px-4 py-3 text-left text-body transition-colors hover:bg-surface-2"
                  >
                    {s.text}
                  </button>
                ))
              )}
            </SpotlightCard>
          </Reveal>
        </div>
      )}
      {courses && courses.length > 0 && (
        <Reveal index={6} as="section" className="flex flex-col gap-3" aria-labelledby="courses-h">
          <h2 id="courses-h" className="text-small tracking-[0.04em] text-ink-2">YOUR COURSES</h2>
          <ul className="grid gap-3 sm:grid-cols-3">
            {(showAll ? courses : courses.slice(0, 3)).map((c) => (
              <li key={c.id}>
                <Link to={`/course/${c.id}`} className="flex h-full flex-col gap-1 rounded-card border border-line bg-surface p-4 transition-colors hover:bg-surface-2">
                  <span className="font-serif text-[22px] leading-7">{c.title}</span>
                  <span className="text-small text-ink-2">
                    {c.unitCount} {c.unitCount === 1 ? "unit" : "units"}
                    {c.cardsDue > 0 ? ` · ${c.cardsDue} cards due` : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {courses.length > 3 && (
            <Button variant="ghost" className="w-fit" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Show fewer" : `Show all ${courses.length}`}
            </Button>
          )}
        </Reveal>
      )}
    </div>
  );
}
