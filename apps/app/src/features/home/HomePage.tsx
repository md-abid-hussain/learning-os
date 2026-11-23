import { useMemo, useState } from "react";
import { Link } from "react-router";
import { AuroraBackdrop, CountUp, GradientText, HoverBorderGradient, OmnibarInput, Reveal, ShinyText, SpotlightCard } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { classifyIntent, intentLabels } from "@/data/intent";
import { useHomeModel } from "@/data/hooks";
import type { JobRow } from "@/data/db";
import { useTitle } from "@/lib/useTitle";
import { openOmnibar } from "@/shell/omnibar";

/**
 * Home. The data comes from the device database through `useHomeModel()` (derived in data/home.ts), the intent preview from
 * `classifyIntent()`. P2 (features/home, features/omnibar) takes over the omnibar behaviour: routing the submit to Ask, Import,
 * the Syllabus flow or the Study coach, and the device model for ambiguous text.
 */
const placeholders = [
  "Paste your semester syllabus, a link, or ask anything about your courses…",
  "Drop a PDF of this week's lecture…",
  "Make me a quiz on process scheduling…",
  "What is round robin, in simple words?",
];
const starters = ["Paste a syllabus", "Import a link", "Ask my library", "Talk to a tutor", "Snap a question"];

function JobRowView({ job }: { job: JobRow }) {
  const pct = Math.round(job.progress * 100);
  return (
    <div>
      <div className="flex items-center justify-between gap-4 text-body leading-6">
        {job.status === "running" ? <ShinyText text={job.title} /> : <span>{job.title}</span>}
        <Chip tone={job.route} className="py-0.5">{job.route === "cloud" ? "Cloud" : "Device"}</Chip>
      </div>
      <div
        role="progressbar"
        aria-label={job.title}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-3 h-1.5 rounded-full bg-surface-2"
      >
        <div className="h-1.5 rounded-full" style={{ width: `${pct}%`, background: job.route === "cloud" ? "var(--signal)" : "var(--device)" }} />
      </div>
    </div>
  );
}

export function Component() {
  useTitle();
  const model = useHomeModel();
  const [draft, setDraft] = useState("");
  const intent = useMemo(() => classifyIntent(draft), [draft]);
  const next = model?.next ?? null;

  return (
    <div className="relative flex flex-col gap-7 sm:gap-8">
      <AuroraBackdrop className="absolute inset-x-0 -top-10 -z-10 h-80" />
      <Reveal as="header">
        <h1 className="max-w-[900px] font-serif text-h2 sm:text-h1">
          What are we <GradientText>learning</GradientText> today?
        </h1>
      </Reveal>

      <Reveal index={1} className="max-w-[960px]">
        <OmnibarInput placeholders={placeholders} onChange={setDraft} onSubmit={() => openOmnibar()} />
        <div className="mt-3 min-h-8 text-small text-ink-2" aria-live="polite">
          {intent ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              <Chip tone="device">{intentLabels[intent.intent]}</Chip>
              {intent.reason}. Reads on this device.
            </span>
          ) : null}
        </div>
      </Reveal>

      <Reveal index={2} className="flex flex-wrap gap-2.5">
        {starters.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => openOmnibar()}
            className="inline-flex h-10 items-center rounded-full border border-line bg-surface px-3.5 text-small font-medium transition-colors hover:bg-surface-2"
          >
            {s}
          </button>
        ))}
      </Reveal>

      {model === undefined ? null : (
        <div className="mt-2 grid gap-4 sm:grid-cols-2 sm:gap-6 min-[1100px]:grid-cols-[1.2fr_1fr_1fr]">
          <Reveal index={3} className="sm:col-span-2 min-[1100px]:col-span-1">
            <SpotlightCard className="flex h-full min-h-[260px] flex-col gap-3">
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
                  <div className="mt-2 flex flex-wrap gap-2.5">
                    {next.course.cardsDue > 0 ? (
                      <Chip>
                        <CountUp value={next.course.cardsDue} />
                        <span>cards due</span>
                      </Chip>
                    ) : null}
                    {next.course.weakConcepts[0] ? <Chip>Weak: {next.course.weakConcepts[0].toLowerCase()}</Chip> : null}
                  </div>
                  <div className="flex-1" />
                  <div className="mt-5 flex flex-wrap gap-3">
                    <HoverBorderGradient onClick={() => undefined} aria-label={`Continue ${next.course.unitTitle}`}>
                      Continue
                    </HoverBorderGradient>
                    <Button variant="outline" asChild>
                      <Link to={`/course/${next.course.id}`}>Ask the tutor</Link>
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-small tracking-[0.04em] text-ink-2">GET STARTED</div>
                  <div className="font-serif text-[34px] leading-[38px]">Add your first course</div>
                  <div className="text-body text-ink-2">Paste a syllabus above and Learning OS builds the outline, the roadmap and the first unit.</div>
                </>
              )}
            </SpotlightCard>
          </Reveal>

          <Reveal index={4}>
            <SpotlightCard className="flex h-full min-h-[260px] flex-col gap-5">
              <div className="text-small tracking-[0.04em] text-ink-2">RUNNING</div>
              {model.running.length === 0 ? (
                <p className="text-ink-2">Nothing running. Builds and indexing show up here while Learning OS is open.</p>
              ) : (
                model.running.map((j) => <JobRowView key={j.id} job={j} />)
              )}
              {model.running.length > 0 ? <div className="mt-auto text-small text-ink-2">Keeps going while Learning OS is open.</div> : null}
            </SpotlightCard>
          </Reveal>

          <Reveal index={5}>
            <SpotlightCard className="flex h-full min-h-[260px] flex-col gap-3">
              <div className="text-small tracking-[0.04em] text-ink-2">SUGGESTED FOR YOU</div>
              {model.suggestions.length === 0 ? (
                <p className="text-ink-2">Suggestions appear once you have a course.</p>
              ) : (
                model.suggestions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => openOmnibar()}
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
    </div>
  );
}
