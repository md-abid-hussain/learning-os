import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { db } from "@/data/db";
import { daysUntil } from "@/data/home";
import { displayLocale } from "@/lib/locale";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { conceptActionPath } from "./lib/paths";
import { buildProgress } from "./lib/progress";
import { useTodayInputs } from "./lib/useTodayInputs";
import { MasteryMeter } from "./ui/MasteryMeter";

const dayLabel = (daysAgo: number) => (daysAgo === 0 ? "Today" : new Intl.DateTimeFormat(displayLocale(), { weekday: "short" }).format(new Date(Date.now() - daysAgo * 86_400_000)));
const examDate = (at: number) => new Intl.DateTimeFormat(displayLocale(), { weekday: "short", day: "numeric", month: "short" }).format(new Date(at));

/**
 * Progress (approved Progress artboard): four totals in one band, every unit with its mastery and what needs work, the last
 * seven days and the exams. Everything from the learner model's read functions, on this device.
 */
export function Component() {
  useTitle("Progress", "Study", "/study");
  const inputs = useTodayInputs();
  const courses = useLiveQuery(() => db.courses.toArray(), []);
  if (!inputs || !courses) return null;
  const now = Date.now();
  const view = buildProgress(inputs, now);
  const exams = courses.filter((c) => c.examAt !== undefined && c.examAt >= now).sort((a, b) => a.examAt! - b.examAt!);
  const maxDay = Math.max(1, ...view.history.map((d) => d.answered + d.cardReviews));
  const quietWeek = view.history.every((d) => d.answered + d.cardReviews === 0);

  if (inputs.length === 0) {
    return (
      <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-1">
        <h1 className="text-h1 font-semibold tracking-[-0.02em]">Progress</h1>
        <p className="text-small text-ink-2">Once you add a course and study a concept, your progress shows up here.</p>
      </div>
    );
  }

  const stats = [
    { label: "Concepts secure", value: view.secure, sub: `of ${view.total}` },
    { label: "Day streak", value: view.streak.current, sub: view.streak.longest > view.streak.current ? `Best ${view.streak.longest}` : "" },
    { label: "Answered this week", value: view.week.answered, sub: view.week.answered > 0 ? `${view.week.correctFirstTime} right first time` : "" },
    { label: "Cards due", value: view.cardsDue, sub: view.cardsDueNextDay > 0 ? `${view.cardsDueNextDay} tomorrow` : "" },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-h1 font-semibold tracking-[-0.02em]">Progress</h1>
        <p className="text-small text-ink-2">{view.activity ? "From what you have studied on this device." : "Nothing studied yet. Open a unit and read a concept to begin."}</p>
      </header>

      <section aria-label="Totals" className="flex flex-wrap overflow-hidden rounded-[12px] border border-line">
        {stats.map((s, i) => (
          <div key={s.label} className={cn("flex min-w-0 flex-[1_1_160px] flex-col gap-0.5 px-4 py-3.5", i > 0 && "border-l border-line")}>
            <span className="truncate text-small text-ink-2">{s.label}</span>
            <span className="text-h1 font-semibold tracking-[-0.02em] tabular-nums">{s.value}</span>
            <span className="min-h-4 truncate text-caption text-ink-2">{s.sub}</span>
          </div>
        ))}
      </section>

      <div className="flex flex-wrap items-start gap-6">
        <section aria-labelledby="units-heading" className="flex min-w-0 flex-[999_1_520px] flex-col gap-2.5">
          <h2 id="units-heading" className="text-h3 font-semibold">
            By unit
          </h2>
          <ul className="overflow-hidden rounded-[12px] border border-line">
            {view.packs.map((p) => (
              <li key={p.packId} className="[&+&]:border-t [&+&]:border-line">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <span className="flex min-w-0 flex-[1_1_240px] flex-col gap-0.5">
                    <Link to={p.base} className="truncate text-body font-medium hover:underline">
                      {p.title}
                    </Link>
                    <span className="truncate text-caption text-ink-2">{[p.courseTitle, `${p.secure} of ${p.total} concepts secure`].filter(Boolean).join(", ")}</span>
                  </span>
                  <MasteryMeter size="sm" level={p.level} started={p.started} className="ml-auto" />
                </div>
                {p.weak.length > 0 && (
                  <details className="group px-4 pb-3">
                    <summary className="flex h-6 w-fit cursor-pointer list-none items-center gap-1 text-caption font-medium [&::-webkit-details-marker]:hidden">
                      <ChevronRight aria-hidden="true" strokeWidth={1.75} className="size-3.5 group-open:rotate-90" />
                      Needs work, {Math.min(p.weak.length, 3)}
                    </summary>
                    <ul className="mt-1.5 overflow-hidden rounded-[8px] border border-line">
                      {p.weak.slice(0, 3).map((w) => (
                        <li key={w.conceptId} className="flex min-h-10 items-center gap-3 py-1.5 pr-1.5 pl-3 [&+&]:border-t [&+&]:border-line">
                          <span className="min-w-0 flex-1 truncate text-small">{w.title}</span>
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
              </li>
            ))}
          </ul>
        </section>

        <aside className="flex min-w-0 flex-[1_1_260px] flex-col gap-6">
          <section aria-labelledby="week-heading" className="flex flex-col gap-2.5">
            <h2 id="week-heading" className="text-h3 font-semibold">
              Last seven days
            </h2>
            <div className="flex flex-col gap-3 rounded-[12px] border border-line px-3 pt-3.5 pb-3">
              <div className="flex gap-0.5">
                {[...view.history].reverse().map((d) => {
                  const total = d.answered + d.cardReviews;
                  const label = dayLabel(d.daysAgo);
                  return (
                    <div key={d.daysAgo} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                      <span aria-hidden="true" className="h-4 text-caption text-ink-2 tabular-nums">
                        {total > 0 ? total : ""}
                      </span>
                      <span className="flex h-[72px] w-full items-end justify-center border-b border-line">
                        <span
                          role="img"
                          aria-label={`${label}: ${d.answered} answered, ${d.cardReviews} cards reviewed`}
                          className="block w-[18px] rounded-t-[3px] bg-ink"
                          style={{ height: `${(total / maxDay) * 100}%`, minHeight: total > 0 ? 3 : 0 }}
                        />
                      </span>
                      <span className={cn("whitespace-nowrap text-caption", d.daysAgo === 0 ? "font-semibold text-ink" : "text-ink-2")}>{label}</span>
                    </div>
                  );
                })}
              </div>
              <span className="text-caption text-ink-2">{quietWeek ? "Nothing answered or reviewed in the last seven days." : "Answers and card reviews each day"}</span>
            </div>
          </section>

          {exams.length > 0 && (
            <section aria-labelledby="exam-heading" className="flex flex-col gap-2.5">
              <h2 id="exam-heading" className="text-h3 font-semibold">
                Exams
              </h2>
              <ul className="overflow-hidden rounded-[12px] border border-line">
                {exams.map((c) => {
                  const left = daysUntil(c.examAt!, now);
                  return (
                    <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3 [&+&]:border-t [&+&]:border-line">
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <Link to={`/course/${c.id}`} className="truncate text-body font-medium hover:underline">
                          {c.title}
                        </Link>
                        <span className="text-caption text-ink-2">{examDate(c.examAt!)}</span>
                      </span>
                      <span className="shrink-0 text-small text-ink-2">{left === 0 ? "today" : `in ${left} ${left === 1 ? "day" : "days"}`}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
