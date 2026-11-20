import { Link } from "react-router";
import { BookOpen, CircleAlert, CircleCheck, Flame, Layers, PenLine, RotateCcw, type LucideIcon } from "lucide-react";
import { MasteryMeter } from "@/components/study/MasteryMeter";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { TodayPlan, TodayRow } from "@/study/today";

const ICON: Record<TodayRow["kind"], LucideIcon> = { cards: Layers, learn: BookOpen, practise: PenLine, review: RotateCcw };

export interface TodayPlanViewProps {
  plan: TodayPlan;
  workspaceId: string;
  /** A phone shows no "Why this plan?" and puts the streak in the subtitle. */
  phone: boolean;
}

/**
 * Today with activity (S3.1): the plan for the day from the learner's mastery and due cards, built on this device by the learner
 * model's planner (plain code, no model call, so no run badge), and the streak and pack progress beside it.
 */
export function TodayPlanView({ plan, workspaceId, phone }: TodayPlanViewProps) {
  const { rows } = plan;
  const sessions = `${rows.length} ${rows.length === 1 ? "session" : "sessions"}`;

  return (
    <div className="grid gap-6 @min-[880px]/stage:grid-cols-[2fr_1fr] @min-[880px]/stage:items-start">
      <div className="space-y-6">
        <section aria-labelledby="plan-title" className="space-y-4 rounded-lg border bg-card p-4 min-[600px]:p-5">
          {rows.length > 0 ? (
            <>
              <header className="space-y-0.5">
                <h2 id="plan-title" className="font-display text-title-s font-semibold">
                  Today's plan
                </h2>
                <p className="text-body text-muted-foreground">
                  About {Math.max(1, Math.round(plan.totalMinutes))} minutes · {sessions}
                </p>
              </header>
              <ol className="divide-y rounded-md border">
                {rows.map((row, index) => (
                  <PlanRow key={row.key} row={row} primary={index === 0} />
                ))}
              </ol>
              {!phone && (
                <details className="group text-body">
                  <summary className="cursor-pointer rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">Why this plan?</summary>
                  <div className="mt-2 space-y-1 text-muted-foreground">
                    <p>Built on this device from what you've mastered.</p>
                    <ul className="list-disc space-y-0.5 pl-5">
                      {plan.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                </details>
              )}
            </>
          ) : plan.studiedToday ? (
            <div className="space-y-3 text-center">
              <CircleCheck aria-hidden className="mx-auto size-8 text-success" />
              <h2 id="plan-title" className="font-display text-title-s font-semibold">
                Done for today
              </h2>
              <p className="text-body text-muted-foreground">You've done what was due. Tomorrow's plan builds on what you studied today.</p>
              <Button asChild variant="secondary" className="pointer-coarse:h-11">
                <Link to={`/w/${workspaceId}/library`}>Open Library</Link>
              </Button>
            </div>
          ) : (
            <div className="space-y-3 text-center">
              <h2 id="plan-title" className="font-display text-title-s font-semibold">
                Nothing due today
              </h2>
              <p className="text-body text-muted-foreground">Practise anything from your Library if you want to.</p>
              <Button asChild variant="secondary" className="pointer-coarse:h-11">
                <Link to={`/w/${workspaceId}/library`}>Open Library</Link>
              </Button>
            </div>
          )}
        </section>
      </div>

      <aside aria-label="Progress" className="space-y-4">
        {!phone && <Streak plan={plan} />}
        {plan.packs.map((pack) => (
          <section key={pack.packId} className="space-y-2 rounded-lg border bg-card p-4">
            <h2 className="font-medium">{pack.title}</h2>
            <MasteryMeter level={pack.level} of={pack.title} note={`${pack.secure} of ${pack.total} concepts secure`} />
            <Link to={pack.base} className="inline-block text-body text-primary underline-offset-4 hover:underline pointer-coarse:py-3">
              Open the pack
            </Link>
          </section>
        ))}
      </aside>
    </div>
  );
}

function PlanRow({ row, primary }: { row: TodayRow; primary: boolean }) {
  const Icon = ICON[row.kind];
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 pointer-coarse:min-h-11">
      <Icon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="font-medium">{row.title}</p>
        <p className="text-caption text-muted-foreground">{row.meta}</p>
        {row.concept && row.kind !== "learn" && <ConceptChip title={row.concept.title} weak={row.concept.weak} />}
        {row.concept && row.kind === "learn" && row.concept.weak && <ConceptChip title={row.concept.title} weak />}
      </div>
      <Button asChild variant={primary ? "default" : "secondary"} size="sm" className="pointer-coarse:h-11 @max-[559px]/stage:ml-auto">
        <Link to={row.to}>
          Start<span className="sr-only">: {row.title}</span>
        </Link>
      </Button>
    </li>
  );
}

/** A concept, as a chip that is only a label: a weak one says so in words and with an icon, never by colour alone. */
function ConceptChip({ title, weak }: { title: string; weak: boolean }) {
  return (
    <span className={cn("mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-caption", weak && "border-warning/50 bg-warning-soft text-foreground")}>
      {weak && <CircleAlert aria-hidden className="size-3.5 text-warning" />}
      {title}
      {weak && <span> Weak</span>}
    </span>
  );
}

export function Streak({ plan }: { plan: TodayPlan }) {
  const { current, longest } = plan.streak;
  return (
    <section aria-label="Day streak" className="space-y-1 rounded-lg border bg-card p-4">
      <p className="flex items-center gap-1.5 text-caption text-muted-foreground">
        <Flame aria-hidden className="size-4" />
        Day streak
      </p>
      <p className="font-display text-stat font-semibold tabular-nums">{current}</p>
      <p className="text-caption text-muted-foreground">{longest > current ? `Your longest is ${longest}` : "Your longest so far"}</p>
    </section>
  );
}
