import type { Course } from "@learning-os/schema";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import { packBase } from "@/features/study/lib/paths";
import type { UnitEntry } from "./lib/useUnitStates";
import type { UnitPhase } from "./lib/unitState";

/**
 * The course roadmap (approved design §5 and mockup): a bordered section with its heading, then numbered 24 px nodes on one
 * line with the unit's title under each, scrolling sideways when the course is long. A ready unit's node is filled; a
 * building one is indigo, a stopped one amber. A built or partly built unit opens; any other goes to its row below.
 */

const NODE: Record<UnitPhase, string> = {
  ready: "border-ink bg-ink text-surface",
  building: "border-cloud bg-surface text-cloud",
  waiting: "border-line bg-surface text-ink-2",
  paused: "border-line bg-surface text-ink-2",
  stopped: "border-warn bg-surface text-warn",
  failed: "border-warn bg-surface text-warn",
  "not-built": "border-line bg-surface text-ink-2",
};

/** Prerequisites the syllabus stated: every roadmap edge except the implicit link from the unit just before. */
export function realPrerequisites(course: Pick<Course, "units" | "roadmap">): Map<string, string[]> {
  const order = [...course.units].sort((a, b) => a.order - b.order).map((u) => u.id);
  const edges = course.roadmap?.type === "flow" ? course.roadmap.edges : [];
  const out = new Map<string, string[]>();
  for (const e of edges) {
    const at = order.indexOf(e.to);
    if (at < 0 || !order.includes(e.from) || order[at - 1] === e.from) continue;
    out.set(e.to, [...(out.get(e.to) ?? []), e.from]);
  }
  return out;
}

export function RoadmapTrack({ course, entries, topics }: { course: Course; entries: readonly UnitEntry[]; topics?: { picked: number; all: number } }) {
  const prereqs = realPrerequisites(course);
  const number = new Map(entries.map((e, i) => [e.unit.id, i + 1]));
  return (
    <section aria-labelledby="roadmap-heading" className="flex flex-col gap-3.5 rounded-[12px] border border-line pb-[18px] pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5">
        <h2 id="roadmap-heading" className="text-h3 font-semibold">
          Roadmap
        </h2>
        {topics && topics.all > 0 && (
          <span className="whitespace-nowrap text-small text-ink-2">
            {topics.picked} of {topics.all} topics picked
          </span>
        )}
      </div>
      <div className="overflow-x-auto px-3">
        <ol className="flex min-w-full">
          {entries.map((entry, i) => {
            const { view, unit } = entry;
            const opens = view.phase === "ready" || view.openable;
            const quiet = view.phase === "not-built" || view.phase === "waiting" || view.phase === "paused";
            const after = (prereqs.get(unit.id) ?? []).map((id) => number.get(id)).filter((n): n is number => n !== undefined);
            const label = `Unit ${i + 1}, ${unit.title}: ${view.chip}${after.length ? `, after unit ${after.join(" and ")}` : ""}`;
            const body = (
              <>
                <span aria-hidden="true" className={cn("absolute top-[11px] h-0.5 bg-line", i === 0 ? "left-1/2" : "left-0", i === entries.length - 1 ? "right-1/2" : "right-0")} />
                <span className={cn("relative box-border grid size-6 place-items-center rounded-full border-2 text-[11px] font-semibold tabular-nums", NODE[view.phase])}>{i + 1}</span>
                <span className={cn("max-w-[104px] text-caption", quiet ? "text-ink-2" : "text-ink")}>{unit.title}</span>
                {after.length > 0 && <span className="text-caption text-ink-2">After {after.join(", ")}</span>}
              </>
            );
            const cls = "relative flex h-full flex-col items-center gap-2 rounded-[8px] text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
            return (
              <li key={unit.id} className="flex-[1_0_112px]">
                {opens ? (
                  <Link to={packBase(entry.packId)} aria-label={label} className={cn(cls, "hover:[&>span:nth-child(3)]:underline")}>
                    {body}
                  </Link>
                ) : (
                  <a href={`#unit-${unit.id}`} aria-label={label} className={cls}>
                    {body}
                  </a>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
