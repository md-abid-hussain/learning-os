import { LEVEL_NAMES } from "@learning-os/learner-model";
import { BookOpen, ChevronRight, GalleryVerticalEnd, Headphones, Network, PencilLine, type LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { useTitle } from "@/lib/useTitle";
import { conceptRows, continueTarget, packLevel, secureCount, studyCounts, ACTION_LABEL } from "./lib/overview";
import { cardsPath, conceptActionPath, learnPath, listenPath, mapPath, practicePath } from "./lib/paths";
import { MasteryMeter } from "./ui/MasteryMeter";
import { usePack } from "./PackLayout";
import { PendingConcepts } from "./ui/PendingConcepts";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * A unit's home, the overview (approved UnitHome): where to continue, every concept with its mastery and next action, the
 * concepts still being written, and the ways to study it. No tab row here: the unit home is the overview. All from the pack
 * and the learner model; no model is asked.
 */
export function Component() {
  const { pack, base, state, courseId, courseTitle } = usePack();
  useTitle(pack.title, courseTitle);
  const now = Date.now();
  const rows = conceptRows(pack, state, now);
  const target = continueTarget(pack, state, now);
  const targetConcept = pack.concepts.find((c) => c.id === target.conceptId)!;
  const counts = studyCounts(pack, state, now);
  const pending = pack.partial?.pending ?? [];
  const titleOf = (id: string) => pack.concepts.find((c) => c.id === id)?.title ?? id;
  const meta = [pack.subject, pack.level, `${secureCount(rows)} of ${rows.length} concepts secure`, pending.length > 0 ? `${pending.length} more being written` : null].filter((m): m is string => !!m);

  const ways: { label: string; sub: string; to: string; icon: LucideIcon }[] = [
    { label: "Learn", sub: `${counts.read} of ${plural(counts.concepts, "concept")} read`, to: learnPath(base, target.conceptId), icon: BookOpen },
    { label: "Practice", sub: counts.questions > 0 ? `${counts.answered} of ${plural(counts.questions, "question")} answered` : "No questions in this unit yet", to: practicePath(base), icon: PencilLine },
    { label: "Cards", sub: counts.cards > 0 ? `${counts.due} due now, ${counts.cards} in all` : "Made from the questions you answer", to: cardsPath(base), icon: GalleryVerticalEnd },
    { label: "Map", sub: "What builds on what, by mastery", to: mapPath(base), icon: Network },
    { label: "Listen", sub: "Audio lessons, play offline", to: listenPath(base), icon: Headphones },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <h1 className="text-h1 font-semibold tracking-[-0.02em]">{pack.title}</h1>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-small text-ink-2">
          {meta.map((m) => (
            <span key={m} className="whitespace-nowrap">
              {m}
            </span>
          ))}
        </p>
      </header>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-6">
          <section aria-labelledby="continue-heading" className="flex flex-col gap-2.5">
            <h2 id="continue-heading" className="text-h3 font-semibold">
              {target.fresh ? "Start here" : "Continue"}
            </h2>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3.5 rounded-[12px] border border-line px-[18px] py-4">
              <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
                <span className="text-[16px] leading-[22px] font-semibold">{targetConcept.title}</span>
                <span className="text-small text-ink-2">{target.partWayThroughLearn ? "You read this but have not answered a question on it yet." : <Markdown inline>{targetConcept.summary}</Markdown>}</span>
              </div>
              <div className="flex shrink-0 gap-2">
                {counts.due > 0 && (
                  <Button variant="outline" asChild>
                    <Link to={cardsPath(base)}>Review {plural(counts.due, "card")}</Link>
                  </Button>
                )}
                <Button asChild>
                  <Link to={conceptActionPath(base, target.action, target.conceptId)}>{ACTION_LABEL[target.action]}</Link>
                </Button>
              </div>
            </div>
          </section>

          <section aria-labelledby="concepts-heading" className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 id="concepts-heading" className="text-h3 font-semibold">
                Concepts
              </h2>
              <span className="whitespace-nowrap text-small text-ink-2">Overall: {LEVEL_NAMES[packLevel(rows)]}</span>
            </div>
            <ul aria-label="Concepts" className="overflow-hidden rounded-[12px] border border-line">
              {rows.map((row, i) => (
                <li key={row.concept.id} className="flex min-h-[52px] flex-wrap items-center gap-x-4 gap-y-2 py-2.5 pr-3.5 pl-4 [&+&]:border-t [&+&]:border-line">
                  <span aria-hidden="true" className="w-[18px] shrink-0 text-small text-ink-2 tabular-nums">
                    {i + 1}
                  </span>
                  <span className="flex min-w-0 flex-[1_1_220px] flex-col gap-0.5">
                    <span className="truncate text-body font-medium">{row.concept.title}</span>
                    {row.blockedBy.length > 0 && <span className="truncate text-caption text-ink-2">Builds on {row.blockedBy.map(titleOf).join(", ")}</span>}
                  </span>
                  <span className="ml-auto flex items-center gap-4">
                    <MasteryMeter size="sm" level={row.mastery.level} started={row.mastery.evidence.lastSeen !== null} />
                    <span className="flex w-[84px] justify-end">
                      <Button variant="outline" size="sm" asChild>
                        <Link to={conceptActionPath(base, row.action, row.concept.id)} aria-label={`${ACTION_LABEL[row.action]}: ${row.concept.title}`}>
                          {ACTION_LABEL[row.action]}
                        </Link>
                      </Button>
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {pending.length > 0 && <PendingConcepts courseId={courseId} packId={pack.id} pending={pending} from={rows.length + 1} />}
          </section>
        </div>

        <aside aria-labelledby="ways-heading" className="flex min-w-0 flex-[1_1_260px] flex-col gap-2.5">
          <h2 id="ways-heading" className="text-h3 font-semibold">
            Ways to study
          </h2>
          <ul className="overflow-hidden rounded-[12px] border border-line">
            {ways.map((w) => (
              <li key={w.label} className="[&+&]:border-t [&+&]:border-line">
                <Link to={w.to} className="flex min-h-[52px] items-center gap-3 py-2 pr-3 pl-3.5 hover:bg-surface-2">
                  <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-surface-2 text-ink-2">
                    <w.icon strokeWidth={1.75} className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-px">
                    <span className="text-body font-medium">{w.label}</span>
                    <span className="text-caption text-ink-2">{w.sub}</span>
                  </span>
                  <ChevronRight aria-hidden="true" strokeWidth={1.75} className="size-4 shrink-0 text-ink-2" />
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
