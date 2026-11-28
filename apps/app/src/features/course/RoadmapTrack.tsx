import type { Course } from "@learning-os/schema";
import { CornerDownRight } from "lucide-react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import { packBase } from "@/features/study/lib/paths";
import type { UnitEntry } from "./lib/useUnitStates";
import type { UnitPhase } from "./lib/unitState";

/**
 * The course roadmap as a track (C19): one small card per unit in wrapped rows, in order, each with its state in words, a
 * colour and a progress ring. A unit that depends on something other than the unit just before it says so ("After 2, 4");
 * the plain next-in-order link is the order itself. A built or partly built unit opens; any other goes to its card below.
 */

const TONE: Record<UnitPhase, string> = {
  ready: "text-device",
  building: "text-cloud",
  waiting: "text-cloud",
  paused: "text-ink-2",
  stopped: "text-warn",
  failed: "text-danger",
  "not-built": "text-ink-2",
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

/** 0 to 1 for the ring: the build's progress while it builds, how much is secure once it is ready. */
export function ringOf(entry: UnitEntry, secure?: { secure: number; total: number }): number {
  const { view } = entry;
  if (view.phase === "ready") return secure && secure.total > 0 ? secure.secure / secure.total : 0;
  if (view.total) return Math.min(1, view.ready / view.total);
  return view.fraction;
}

function Ring({ value, className }: { value: number; className: string }) {
  const r = 9;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn("size-6 shrink-0 -rotate-90", className)}>
      <circle cx="12" cy="12" r={r} fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="3" />
      <circle cx="12" cy="12" r={r} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${c * Math.max(0, Math.min(1, value))} ${c}`} />
    </svg>
  );
}

export function RoadmapTrack({ course, entries, secure }: { course: Course; entries: readonly UnitEntry[]; secure: (packId: string) => { secure: number; total: number } | undefined }) {
  const prereqs = realPrerequisites(course);
  const number = new Map(entries.map((e, i) => [e.unit.id, i + 1]));
  return (
    <ol className="grid grid-cols-[repeat(auto-fill,minmax(196px,1fr))] gap-2.5">
      {entries.map((entry, i) => {
        const { view, unit } = entry;
        const opens = view.phase === "ready" || view.openable;
        const after = (prereqs.get(unit.id) ?? []).map((id) => number.get(id)).filter((n): n is number => n !== undefined);
        const value = ringOf(entry, secure(entry.packId));
        const body = (
          <>
            <span className="flex items-start gap-2.5">
              <Ring value={value} className={TONE[view.phase]} />
              <span className="min-w-0 flex-1">
                <span className="flex gap-2 text-caption text-ink-2">
                  <span>{i + 1}</span>
                  <span className={TONE[view.phase]}>{view.chip}</span>
                </span>
                <span className="line-clamp-2 text-small font-medium text-ink">{unit.title}</span>
              </span>
            </span>
            {after.length > 0 && (
              <span className="mt-1.5 flex items-center gap-1 text-caption text-ink-2">
                <CornerDownRight aria-hidden="true" className="size-3.5" />
                After {after.join(", ")}
              </span>
            )}
          </>
        );
        const label = `Unit ${i + 1}, ${unit.title}: ${view.line}${after.length ? `. After unit ${after.join(", ")}` : ""}`;
        const cls = "flex h-full flex-col rounded-card border border-line bg-surface p-3 transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2";
        return (
          <li key={unit.id}>
            {opens ? (
              <Link to={packBase(entry.packId)} aria-label={label} className={cls}>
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
  );
}
