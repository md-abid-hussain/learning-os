import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router";
import { CountUp, Reveal } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { db } from "@/data/db";
import { daysUntil } from "@/data/home";
import { useTitle } from "@/lib/useTitle";
import { conceptActionPath } from "./lib/paths";
import { buildProgress } from "./lib/progress";
import { useTodayInputs } from "./lib/useTodayInputs";
import { MasteryMeter } from "./ui/MasteryMeter";
import { displayLocale } from "@/lib/locale";

const dayLabel = (daysAgo: number) => (daysAgo === 0 ? "Today" : new Intl.DateTimeFormat(displayLocale(), { weekday: "short" }).format(new Date(Date.now() - daysAgo * 86_400_000)));

const examDate = (at: number) => new Intl.DateTimeFormat(displayLocale(), { weekday: "short", day: "numeric", month: "short" }).format(new Date(at));

/** Progress: mastery per unit, the streak, this week, cards due, exam countdown. Everything from the learner model's read functions, on this device. */
export function Component() {
  useTitle("Progress");
  const inputs = useTodayInputs();
  const courses = useLiveQuery(() => db.courses.toArray(), []);
  if (!inputs || !courses) return null;
  const now = Date.now();
  const view = buildProgress(inputs, now);
  const exams = courses.filter((c) => c.examAt !== undefined && c.examAt >= now).sort((a, b) => a.examAt! - b.examAt!);
  const maxDay = Math.max(1, ...view.history.map((d) => d.answered + d.cardReviews));

  if (inputs.length === 0) {
    return (
      <div className="max-w-[720px] pt-6">
        <h1 className="text-h2 font-semibold">Progress</h1>
        <p className="mt-3 text-body text-ink-2">Once you add a course and study a concept, your progress shows up here.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <Reveal as="header" className="flex flex-col gap-2">
        <h1 className="text-h1 font-semibold">Progress</h1>
        <p className="text-body text-ink-2">
          {view.activity ? "From what you have studied on this device." : "Nothing studied yet. Open a unit and read a concept to begin."}
        </p>
      </Reveal>

      <Reveal className="grid grid-cols-2 divide-line overflow-hidden rounded-[12px] border border-line bg-surface min-[900px]:grid-cols-4 [&>*]:border-line max-[899px]:[&>*:nth-child(-n+2)]:border-b [&>*:not(:last-child)]:min-[900px]:border-r max-[899px]:[&>*:nth-child(odd)]:border-r">
        {[
          { label: "Concepts secure", value: view.secure, suffix: ` / ${view.total}` },
          { label: "Day streak", value: view.streak.current, suffix: view.streak.longest > view.streak.current ? ` best ${view.streak.longest}` : "" },
          { label: "Answered this week", value: view.week.answered, suffix: view.week.answered > 0 ? `${view.week.correctFirstTime} right first time` : "" },
          { label: "Cards due", value: view.cardsDue, suffix: view.cardsDueNextDay > 0 ? `${view.cardsDueNextDay} tomorrow` : "" },
        ].map((s) => (
          <div key={s.label} className="flex flex-col gap-1 px-4 py-3">
            <div className="text-caption text-ink-2">{s.label}</div>
            <div className="text-h1 font-semibold tabular-nums">
              <CountUp value={s.value} />
            </div>
            <div className="text-caption text-ink-2">{s.suffix.trim() || " "}</div>
          </div>
        ))}
      </Reveal>

      <Reveal as="section" aria-label="Last seven days" className="flex flex-col gap-3">
        <h2 className="text-h3 font-semibold">Last seven days</h2>
        <div className="relative flex h-40 items-end gap-3 rounded-card border border-line bg-surface p-4">
          {maxDay === 1 && view.history.every((d) => d.answered + d.cardReviews === 0) && (
            <p className="absolute inset-x-4 top-4 text-small text-ink-2">Nothing answered or reviewed in the last seven days.</p>
          )}
          {[...view.history].reverse().map((d) => {
            const total = d.answered + d.cardReviews;
            return (
              <div key={d.daysAgo} className="flex flex-1 flex-col items-center gap-1.5">
                <span aria-hidden="true" className="h-4 text-caption tabular-nums text-ink-2">
                  {total > 0 ? total : ""}
                </span>
                <div className="flex h-20 w-full items-end">
                  <div className="w-full rounded-t bg-ink" style={{ height: `${(total / maxDay) * 100}%`, minHeight: total > 0 ? 4 : 0 }} role="img" aria-label={`${dayLabel(d.daysAgo)}: ${d.answered} answered, ${d.cardReviews} cards reviewed`} />
                </div>
                <span className="text-caption text-ink-2">{dayLabel(d.daysAgo)}</span>
              </div>
            );
          })}
        </div>
      </Reveal>

      {exams.length > 0 && (
        <Reveal as="section" aria-label="Exams" className="flex flex-col gap-3">
          <h2 className="text-h3 font-semibold">Exams</h2>
          <ul className="flex flex-col gap-2">
            {exams.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 rounded-card border border-line bg-surface p-4">
                <span className="flex min-w-0 flex-col">
                  <Link to={`/course/${c.id}`} className="text-body font-medium">
                    {c.title}
                  </Link>
                  <span className="text-small text-ink-2">{examDate(c.examAt!)}</span>
                </span>
                <span className="text-body text-ink-2">
                  in <CountUp value={daysUntil(c.examAt!, now)} /> days
                </span>
              </li>
            ))}
          </ul>
        </Reveal>
      )}

      <Reveal as="section" aria-label="Units" className="flex flex-col gap-3">
        <h2 className="text-h3 font-semibold">By unit</h2>
        <div className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
          {view.packs.map((p) => (
            <article key={p.packId} className="flex flex-col gap-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Link to={p.base} className="inline-flex text-h3 font-semibold [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:items-center">
                  {p.title}
                </Link>
                <MasteryMeter level={p.level} started={p.started} />
              </div>
              <p className="text-small text-ink-2">
                {p.secure} of {p.total} concepts secure
              </p>
              {p.weak.length > 0 && (
                <details className="group">
                  <summary className="w-fit cursor-pointer rounded-sm py-1 text-small font-medium [@media(pointer:coarse)]:py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
                    Needs work ({Math.min(p.weak.length, 3)})
                  </summary>
                  <ul className="mt-2 flex flex-col gap-2">
                  {p.weak.slice(0, 3).map((w) => (
                    <li key={w.conceptId} className="flex items-center justify-between gap-3 rounded-control bg-surface-2 px-3.5 py-2.5">
                      <span className="text-body">
                        {w.title}
                      </span>
                      <Button variant="outline" size="sm" asChild>
                        <Link to={conceptActionPath(p.base, w.action, w.conceptId)} aria-label={`Work on ${w.title}`}>
                          Work on it
                        </Link>
                      </Button>
                    </li>
                  ))}
                  </ul>
                </details>
              )}
            </article>
          ))}
        </div>
      </Reveal>
    </div>
  );
}
