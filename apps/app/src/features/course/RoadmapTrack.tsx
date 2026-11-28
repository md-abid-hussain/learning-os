import type { Course } from "@learning-os/schema";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import { packBase } from "@/features/study/lib/paths";
import type { UnitEntry } from "./lib/useUnitStates";
import type { UnitPhase } from "./lib/unitState";

/**
 * The course roadmap (approved design §5): numbered nodes on one line, the unit's title under each, scrolling sideways when
 * the course is long. A node's ring says its state (filled when ready, indigo while building, amber when stopped). A built or
 * partly built unit opens; any other goes to its row below.
 */

const NODE: Record<UnitPhase, string> = {
  ready: "border-success bg-success text-surface",
  building: "border-cloud text-cloud",
  waiting: "border-line text-ink-2",
  paused: "border-line text-ink-2",
  stopped: "border-warn text-warn",
  failed: "border-warn text-warn",
  "not-built": "border-line text-ink-2",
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

export function RoadmapTrack({ course, entries }: { course: Course; entries: readonly UnitEntry[] }) {
  const prereqs = realPrerequisites(course);
  const number = new Map(entries.map((e, i) => [e.unit.id, i + 1]));
  return (
    <div className="overflow-x-auto rounded-[12px] border border-line">
      <ol className="flex min-w-max px-2 py-4">
        {entries.map((entry, i) => {
          const { view, unit } = entry;
          const opens = view.phase === "ready" || view.openable;
          const after = (prereqs.get(unit.id) ?? []).map((id) => number.get(id)).filter((n): n is number => n !== undefined);
          const label = `Unit ${i + 1}, ${unit.title}: ${view.chip}${after.length ? `, after unit ${after.join(" and ")}` : ""}`;
          const node = (
            <>
              <span className="relative flex w-full items-center justify-center">
                {i > 0 && <span aria-hidden="true" className="absolute right-1/2 left-0 mr-4 h-px bg-line" />}
                {i < entries.length - 1 && <span aria-hidden="true" className="absolute right-0 left-1/2 ml-4 h-px bg-line" />}
                <span className={cn("relative grid size-8 place-items-center rounded-full border-2 bg-surface text-caption font-semibold tabular-nums", NODE[view.phase])}>{i + 1}</span>
              </span>
              <span className="mt-2 line-clamp-2 px-1 text-center text-caption text-ink">{unit.title}</span>
              {after.length > 0 && <span className="text-center text-caption text-ink-2">After {after.join(", ")}</span>}
            </>
          );
          const cls = "flex w-[120px] flex-col items-center rounded-[8px] py-1 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
          return (
            <li key={unit.id} className="shrink-0">
              {opens ? (
                <Link to={packBase(entry.packId)} aria-label={label} className={cls}>
                  {node}
                </Link>
              ) : (
                <a href={`#unit-${unit.id}`} aria-label={label} className={cls}>
                  {node}
                </a>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
