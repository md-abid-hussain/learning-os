import { Flame, Headphones } from "lucide-react";
import { Link } from "react-router";
import { Chip } from "@/components/ui/chip";
import { useTitle } from "@/lib/useTitle";
import { buildToday, DEFAULT_MINUTES } from "./lib/today";
import { useTodayInputs } from "./lib/useTodayInputs";
import { StudyUnits } from "./ui/StudyUnits";
import { Button } from "@/components/ui/button";
import { db } from "@/data/db";
import { SampleOffer } from "@/features/home/SampleOffer";
import { useLiveQuery } from "dexie-react-hooks";

/**
 * Study opens on Today's queue: a short ordered list from the learner model (cards due first, then weak concepts, fading
 * ones and the next new concept), then every unit on this device. Plain code on this device: no model is asked.
 */
export function Component() {
  useTitle("Study");
  const inputs = useTodayInputs();
  const courseCount = useLiveQuery(() => db.courses.count(), []);
  if (inputs === undefined || courseCount === undefined) return null;
  const plan = buildToday(inputs, Date.now(), DEFAULT_MINUTES);

  if (inputs.length === 0 && courseCount === 0) {
    return (
      <div className="mx-auto flex w-full max-w-[1100px] flex-col items-start gap-3 pt-2">
        <h1 className="text-h1 font-semibold">Nothing to study yet</h1>
        <p className="text-body text-ink-2">Add a course from your syllabus, or try a ready-made one first.</p>
        <div className="flex flex-wrap gap-3">
          <Button asChild>
            <Link to="/course/new">Add a course</Link>
          </Button>
          <SampleOffer />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
          <h1 className="text-h1 font-semibold tracking-[-0.02em]">Today’s plan</h1>
          <p className="text-small text-ink-2">
            {plan.rows.length > 0
              ? `About ${plan.totalMinutes} ${plan.totalMinutes === 1 ? "minute" : "minutes"}, from the ${DEFAULT_MINUTES} you have`
              : plan.studiedToday
                ? "You have done today’s work. Come back tomorrow, or open a unit below to go on."
                : "Nothing is scheduled. Open a unit below to start."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {plan.streak.current > 0 && (
            <Chip tone="outline">
              <Flame aria-hidden="true" strokeWidth={1.75} className="size-3.5" /> {plan.streak.current} day streak
            </Chip>
          )}
          <Button variant="outline" asChild>
            <Link to="/study/progress">Progress</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to="/notes">Notes</Link>
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-6">
          {plan.rows.length > 0 && (
            <ol aria-label="Today’s plan, in order" className="overflow-hidden rounded-[12px] border border-line">
              {plan.rows.map((row, i) => (
                <li key={row.key} className="flex items-center gap-1 pr-2.5 [&+&]:border-t [&+&]:border-line">
                  <Link to={row.to} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2.5 pr-2 pl-4 hover:bg-surface-2">
                    <span aria-hidden="true" className="w-[18px] shrink-0 text-small text-ink-2 tabular-nums">
                      {i + 1}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-body font-medium">{row.title}</span>
                      <span className="truncate text-caption text-ink-2">{row.meta}</span>
                    </span>
                    {row.concept?.weak && (
                      <Chip tone="outline" className="shrink-0">
                        Weak
                      </Chip>
                    )}
                  </Link>
                  {row.listenTo ? (
                    <Link
                      to={row.listenTo}
                      aria-label={`Listen to ${row.concept?.title ?? "this concept"}`}
                      title="Listen"
                      className="grid size-8 shrink-0 place-items-center rounded-[8px] border border-line text-ink-2 hover:bg-surface-2 hover:text-ink"
                    >
                      <Headphones aria-hidden="true" strokeWidth={1.75} className="size-4" />
                    </Link>
                  ) : (
                    <span aria-hidden="true" className="size-8 shrink-0" />
                  )}
                </li>
              ))}
            </ol>
          )}

          <section aria-labelledby="units-heading" className="flex flex-col gap-2.5">
            <h2 id="units-heading" className="text-h3 font-semibold">
              Your units
            </h2>
            <StudyUnits packs={plan.packs} />
          </section>
        </div>

        {plan.rows.length > 0 && plan.reasons.length > 0 && (
          <aside aria-labelledby="why-heading" className="flex min-w-0 flex-[1_1_260px] flex-col gap-2.5">
            <h2 id="why-heading" className="text-h3 font-semibold">
              Why this plan
            </h2>
            <ul className="rounded-[12px] border border-line py-1">
              {plan.reasons.map((r) => (
                <li key={`${r.unit}:${r.text}`} className="flex flex-col gap-0.5 px-3.5 py-[9px]">
                  <span className="text-small text-ink">{r.text}</span>
                  <span className="text-caption text-ink-2">{r.unit}</span>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </div>
  );
}
