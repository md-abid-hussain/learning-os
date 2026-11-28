import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/features/course/ui/StatusPill";
import { cn } from "@/lib/utils";
import { db } from "@/data/db";
import { startUnitBuild } from "@/features/course/lib/unitActions";
import type { UnitPhase } from "@/features/course/lib/unitState";
import { useUnitStates, type UnitEntry } from "@/features/course/lib/useUnitStates";
import type { PackProgress } from "../lib/today";
import { packBase } from "../lib/paths";
import { useAllPacks } from "../lib/usePacks";
import { MasteryMeter } from "./MasteryMeter";

interface Tile {
  key: string;
  title: string;
  entry?: UnitEntry;
  progress?: PackProgress;
}

interface Group {
  id: string;
  title: string;
  tiles: Tile[];
}

/** The learner's units grouped by course, in course order (C10). Syllabus courses list every unit, built or not; a course of packs lists its packs. */
export function groupUnits(courses: readonly { id: string; title: string }[], entries: readonly UnitEntry[], packs: readonly PackProgress[], courseOf: ReadonlyMap<string, string>): Group[] {
  const byPack = new Map(packs.map((p) => [p.packId, p]));
  const used = new Set<string>();
  const groups: Group[] = [];
  for (const course of courses) {
    const units = entries.filter((e) => e.courseId === course.id);
    const tiles: Tile[] = units.length
      ? units.map((e) => {
          used.add(e.packId);
          return { key: e.unit.id, title: e.unit.title, entry: e, ...(byPack.has(e.packId) ? { progress: byPack.get(e.packId)! } : {}) };
        })
      : packs.filter((p) => courseOf.get(p.packId) === course.id).map((p) => (used.add(p.packId), { key: p.packId, title: p.title, progress: p }));
    if (tiles.length) groups.push({ id: course.id, title: course.title, tiles });
  }
  const rest = packs.filter((p) => !used.has(p.packId));
  if (rest.length) groups.push({ id: "", title: "Other units", tiles: rest.map((p) => ({ key: p.packId, title: p.title, progress: p })) });
  return groups;
}

/** One unit as a row (approved StudyToday): its title and how far it is, then the meter; a unit not ready yet shows its status and the one action that fits. */
function UnitRow({ tile }: { tile: Tile }) {
  const { entry, progress } = tile;
  const view = entry?.view;
  const phase: UnitPhase = view?.phase ?? "ready";
  const opens = phase === "ready" || !!view?.openable;
  const to = progress?.base ?? (entry ? packBase(entry.packId) : undefined);
  const meta = phase === "ready" ? (progress ? `${progress.secure} of ${progress.total} concepts secure` : "") : (view?.line ?? "");
  const action = entry && (phase === "not-built" || phase === "stopped" || phase === "failed") ? (phase === "not-built" ? "Build" : phase === "stopped" ? "Resume" : "Try again") : null;
  const body = (
    <>
      <span className="flex min-w-0 flex-[1_1_200px] flex-col gap-px">
        <span className="truncate text-body font-medium">{tile.title}</span>
        {meta && <span className="truncate text-caption text-ink-2">{meta}</span>}
      </span>
      {progress && opens && <MasteryMeter size="sm" level={progress.level} started={progress.started} className="ml-auto" />}
    </>
  );
  const rowClass = "flex min-h-[52px] min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-2";
  return (
    <li className="flex flex-wrap items-center border-t border-line">
      {opens && to ? (
        <Link to={to} className={cn(rowClass, "hover:bg-surface-2")}>
          {body}
        </Link>
      ) : (
        <div className={rowClass}>{body}</div>
      )}
      {view && phase !== "ready" && (
        <span className="flex shrink-0 items-center gap-2 px-4 py-2">
          <StatusPill view={view} />
          {action && (
            <Button size="sm" variant={phase === "not-built" ? "default" : "outline"} onClick={() => void startUnitBuild(entry!.courseId, entry!.courseTitle, entry!.unit)} aria-label={`${action}: ${tile.title}`}>
              {action}
            </Button>
          )}
        </span>
      )}
    </li>
  );
}

/** The units of a course not built yet, as one closed row at the end of its group: a long syllabus does not bury the units in use. */
function NotBuilt({ tiles }: { tiles: Tile[] }) {
  if (tiles.length === 0) return null;
  return (
    <li className="border-t border-line">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-small text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden="true" strokeWidth={1.75} className="size-4 group-open:rotate-90" />
          {tiles.length === 1 ? "1 unit not built yet" : `${tiles.length} units not built yet`}
        </summary>
        <ul>
          {tiles.map((t) => (
            <li key={t.key} className="flex min-h-11 items-center justify-between gap-3 border-t border-line py-1.5 pr-4 pl-10 text-small">
              <span className="min-w-0 truncate">{t.title}</span>
              {t.entry && (
                <Button size="sm" variant="outline" onClick={() => void startUnitBuild(t.entry!.courseId, t.entry!.courseTitle, t.entry!.unit)} aria-label={`Build ${t.title}`}>
                  Build
                </Button>
              )}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

/** Study's "Your units": one panel, a band per course, every unit as a row with its mastery, whatever its state. */
export function StudyUnits({ packs }: { packs: readonly PackProgress[] }) {
  const courses = useLiveQuery(async () => (await db.courses.toArray()).sort((a, b) => b.updatedAt - a.updatedAt).map((c) => ({ id: c.id, title: c.title })), []);
  const entries = useUnitStates();
  const all = useAllPacks();
  if (!courses || !entries || !all) return null;
  const courseOf = new Map(all.map((p) => [p.pack.id, p.row.courseId]));
  const groups = groupUnits(courses, entries, packs, courseOf);
  if (groups.length === 0) return null;
  return (
    <div className="overflow-hidden rounded-[12px] border border-line">
      {groups.map((g, i) => {
        const built = g.tiles.filter((t) => t.entry?.view.phase !== "not-built");
        return (
          <div key={g.id || "other"} className={cn(i > 0 && "border-t border-line")}>
            <h3 className="flex h-8 items-center bg-surface-2 px-4 text-caption font-medium text-ink-2">
              {g.id ? (
                <Link to={`/course/${g.id}`} className="truncate hover:text-ink hover:underline">
                  {g.title}
                </Link>
              ) : (
                g.title
              )}
            </h3>
            <ul aria-label={`${g.title} units`} className="[&>li:first-child]:border-t-0">
              {built.map((t) => (
                <UnitRow key={t.key} tile={t} />
              ))}
              <NotBuilt tiles={g.tiles.filter((t) => t.entry?.view.phase === "not-built")} />
            </ul>
          </div>
        );
      })}
    </div>
  );
}
