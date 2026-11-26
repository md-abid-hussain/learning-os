import { Flame, Headphones } from "lucide-react";
import { Link } from "react-router";
import { CountUp, Reveal, SpotlightCard } from "@/components/fx";
import { Chip } from "@/components/ui/chip";
import { useTitle } from "@/lib/useTitle";
import { buildToday, DEFAULT_MINUTES } from "./lib/today";
import { useTodayInputs } from "./lib/useTodayInputs";
import { MasteryMeter } from "./ui/MasteryMeter";

const KIND_LABEL = { cards: "Cards", learn: "Learn", practise: "Practice", review: "Review" } as const;

/**
 * Study opens on Today's queue: a short ordered list from the learner model (cards due first, then weak concepts, fading
 * ones and the next new concept), then every unit on this device. Plain code on this device: no model is asked.
 */
export function Component() {
  useTitle("Study");
  const inputs = useTodayInputs();
  if (inputs === undefined) return null;
  const plan = buildToday(inputs, Date.now(), DEFAULT_MINUTES);

  if (inputs.length === 0) {
    return (
      <Reveal className="flex max-w-[720px] flex-col gap-3 pt-6">
        <h1 className="font-serif text-h2">Nothing to study yet</h1>
        <p className="text-body text-ink-2">Add a course from Home: paste a syllabus or a link, and your first unit appears here.</p>
      </Reveal>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <Reveal as="header" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-serif text-h2 sm:text-h1">Today</h1>
          <Link to="/study/progress" className="ml-auto inline-flex h-10 items-center rounded-full border border-line px-4 text-small font-medium hover:bg-surface-2">
            Progress
          </Link>
          <Link to="/notes" className="inline-flex h-10 items-center rounded-full border border-line px-4 text-small font-medium hover:bg-surface-2">
            Notes
          </Link>
          {plan.streak.current > 0 && (
            <Chip tone="outline">
              <Flame aria-hidden="true" className="size-4" /> <CountUp value={plan.streak.current} /> day streak
            </Chip>
          )}
        </div>
        <p className="text-body text-ink-2">
          {plan.rows.length > 0
            ? `${plan.totalMinutes} minutes of the ${DEFAULT_MINUTES} you have. ${plan.reasons[0] ?? ""}`
            : plan.studiedToday
              ? "You have done today's work. Come back tomorrow, or open a unit below to go on."
              : "Nothing is scheduled. Open a unit below to start."}
        </p>
      </Reveal>

      {plan.rows.length > 0 && (
        <Reveal index={1} as="section" aria-label="Queue" className="flex flex-col gap-2.5">
          <ol className="flex flex-col gap-2.5">
            {plan.rows.map((row, i) => (
              <li key={row.key} className="flex items-center gap-2 rounded-card border border-line bg-surface transition-colors hover:bg-surface-2">
                <Link to={row.to} className="flex min-w-0 flex-1 items-center gap-4 p-4">
                  <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-surface-2 font-mono text-mono">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-medium">{row.title}</span>
                    <span className="block text-small text-ink-2">{row.meta}</span>
                  </span>
                  {row.concept?.weak && <Chip tone="outline">Weak</Chip>}
                  <Chip>{KIND_LABEL[row.kind]}</Chip>
                </Link>
                {row.listenTo && (
                  <Link to={row.listenTo} aria-label={`Listen to ${row.concept?.title ?? "this concept"}`} title="Listen" className="mr-3 grid size-10 shrink-0 place-items-center rounded-full border border-line text-ink-2 transition-colors hover:bg-surface hover:text-ink">
                    <Headphones aria-hidden="true" className="size-4" />
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </Reveal>
      )}

      <Reveal index={2} as="section" aria-label="Units" className="flex flex-col gap-3">
        <h2 className="text-small font-medium uppercase tracking-wide text-ink-2">Your units</h2>
        <div className="grid gap-4 sm:grid-cols-2 min-[1100px]:grid-cols-3">
          {plan.packs.map((p) => (
            <SpotlightCard key={p.packId} className="flex flex-col gap-3">
              <Link to={p.base} className="font-serif text-[24px] leading-7 after:absolute after:inset-0">
                {p.title}
              </Link>
              <MasteryMeter level={p.level} />
              <span className="text-small text-ink-2">
                {p.secure} of {p.total} concepts secure
              </span>
            </SpotlightCard>
          ))}
        </div>
      </Reveal>
    </div>
  );
}
