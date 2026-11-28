import { Markdown } from "@/components/content/Markdown";
import { Link } from "react-router";
import { CountUp, Reveal } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { useTitle } from "@/lib/useTitle";
import { conceptRows, continueTarget, dueCount, packLevel, secureCount, ACTION_LABEL } from "./lib/overview";
import { cardsPath, conceptActionPath } from "./lib/paths";
import { MasteryMeter } from "./ui/MasteryMeter";
import { usePack } from "./PackLayout";
import { PendingConcepts } from "./ui/PendingConcepts";

/** A unit's overview: where to continue, every concept with its mastery and next action, and the cards due. All from the pack and the learner model. */
export function Component() {
  const { pack, base, state, courseId } = usePack();
  useTitle(pack.title, usePack().courseTitle);
  const now = Date.now();
  const rows = conceptRows(pack, state, now);
  const target = continueTarget(pack, state, now);
  const targetConcept = pack.concepts.find((c) => c.id === target.conceptId)!;
  const due = dueCount(state, now);
  const secure = secureCount(rows);
  const pending = pack.partial?.pending ?? [];

  return (
    <div className="flex flex-col gap-8">
      <Reveal as="header" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 text-small text-ink-2">
          <Chip>{pack.subject}</Chip>
          <Chip>{pack.level}</Chip>
        </div>
        <h1 className="text-h1 font-semibold">{pack.title}</h1>
        <p className="text-body text-ink-2">
          <CountUp value={secure} /> of {rows.length} concepts secure
          {pending.length > 0 ? `, ${pending.length} more being written` : ""}
        </p>
      </Reveal>

      <Reveal>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-[12px] border border-line bg-surface px-4 py-3">
          <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
            <div className="text-caption font-medium text-ink-2">{target.fresh ? "Start here" : "Continue"}</div>
            <div className="truncate text-body font-medium text-ink">{targetConcept.title}</div>
            <div className="line-clamp-2 text-caption text-ink-2">{target.partWayThroughLearn ? "You read this but did not answer a question yet." : <Markdown inline>{targetConcept.summary}</Markdown>}</div>
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button asChild>
              <Link to={conceptActionPath(base, target.action, target.conceptId)}>{ACTION_LABEL[target.action]}</Link>
            </Button>
            {due > 0 && (
              <Button variant="outline" asChild>
                <Link to={cardsPath(base)}>
                  Review {due} {due === 1 ? "card" : "cards"}
                </Link>
              </Button>
            )}
          </div>
        </div>
      </Reveal>

      <Reveal as="section" aria-label="Concepts" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 className="text-h3 font-semibold">Concepts</h2>
          <span className="text-small text-ink-2">Overall {packLevelName(rows)}</span>
        </div>
        <ul className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
          {rows.map((row, i) => (
            <li key={row.concept.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 p-4">
              <span className="w-6 text-small tabular-nums text-ink-2" aria-hidden="true">{i + 1}</span>
              <div className="min-w-0 flex-1 basis-56">
                <div className="text-body font-medium">{row.concept.title}</div>
                {row.blockedBy.length > 0 && (
                  <div className="text-small text-ink-2">
                    Builds on {row.blockedBy.map((id) => pack.concepts.find((c) => c.id === id)?.title ?? id).join(", ")}
                  </div>
                )}
              </div>
              <MasteryMeter level={row.mastery.level} />
              <Button variant="outline" size="sm" asChild>
                <Link to={conceptActionPath(base, row.action, row.concept.id)} aria-label={`${ACTION_LABEL[row.action]}: ${row.concept.title}`}>
                  {ACTION_LABEL[row.action]}
                </Link>
              </Button>
            </li>
          ))}
        </ul>
        {pending.length > 0 && <PendingConcepts courseId={courseId} packId={pack.id} pending={pending} from={rows.length + 1} />}
      </Reveal>
    </div>
  );
}

function packLevelName(rows: ReturnType<typeof conceptRows>): string {
  return ["not started", "introduced", "practising", "secure", "mastered"][packLevel(rows)]!;
}
