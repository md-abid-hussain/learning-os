import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { db } from "@/data/db";
import { startUnitBuild } from "@/features/course/lib/unitActions";
import type { UnitPhase } from "@/features/course/lib/unitState";
import { useUnitStates, type UnitEntry } from "@/features/course/lib/useUnitStates";
import type { PackProgress } from "../lib/today";
import { packBase } from "../lib/paths";
import { useAllPacks } from "../lib/usePacks";
import { MasteryBar, StatusPill } from "@/features/course/ui/StatusPill";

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

function UnitRowLite({ tile }: { tile: Tile }) {
  const { entry, progress } = tile;
  const view = entry?.view;
  const phase: UnitPhase = view?.phase ?? "ready";
  const opens = phase === "ready" || !!view?.openable;
  const to = progress?.base ?? (entry ? packBase(entry.packId) : undefined);
  const sub = view && phase !== "ready" ? view.line : progress ? `${progress.secure} of ${progress.total} concepts secure` : "";
  const resume = entry && (phase === "stopped" || phase === "failed");
  return (
    <li className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-[1_1_220px]">
        {opens && to ? (
          <Link to={to} className="block truncate text-body font-medium text-ink hover:underline">
            {tile.title}
          </Link>
        ) : (
          <span className="block truncate text-body font-medium text-ink">{tile.title}</span>
        )}
        {sub && <span className="block truncate text-caption text-ink-2">{sub}</span>}
      </div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
        <StatusPill view={view ?? { phase: "ready", ready: 0 }} />
        {progress ? <MasteryBar value={progress.total ? progress.secure / progress.total : 0} label={`${progress.secure} of ${progress.total} concepts secure`} /> : <span aria-hidden="true" className="hidden w-[154px] sm:block" />}
        <div className="flex min-w-[88px] justify-end">
          {resume ? (
            <Button onClick={() => void startUnitBuild(entry.courseId, entry.courseTitle, entry.unit)}>{phase === "stopped" ? "Resume" : "Try again"}</Button>
          ) : opens && to ? (
            <Button variant="outline" asChild>
              <Link to={to}>Open</Link>
            </Button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/** The units of a course not built yet, as one collapsed row at the end of its panel: a long syllabus does not bury the units in use. */
function NotBuilt({ tiles }: { tiles: Tile[] }) {
  if (tiles.length === 0) return null;
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-small text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden="true" className="size-4 transition-transform group-open:rotate-90" strokeWidth={1.75} />
          {tiles.length === 1 ? "1 unit not built yet" : `${tiles.length} units not built yet`}
        </summary>
        <ul className="divide-y divide-line border-t border-line">
          {tiles.map((t) => (
            <li key={t.key} className="flex items-center justify-between gap-3 py-2 pl-10 pr-4 text-small">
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

/** Study's "Your units": every course of the learner's with its units, whatever their state, and what can be done now. */
export function StudyUnits({ packs }: { packs: readonly PackProgress[] }) {
  const courses = useLiveQuery(async () => (await db.courses.toArray()).sort((a, b) => b.updatedAt - a.updatedAt).map((c) => ({ id: c.id, title: c.title })), []);
  const entries = useUnitStates();
  const all = useAllPacks();
  if (!courses || !entries || !all) return null;
  const courseOf = new Map(all.map((p) => [p.pack.id, p.row.courseId]));
  const groups = groupUnits(courses, entries, packs, courseOf);
  return (
    <div className="flex flex-col gap-6">
      {groups.map((g) => (
        <section key={g.id || "other"} aria-label={g.title} className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-body font-medium text-ink">{g.title}</h3>
            {g.id && (
              <Link to={`/course/${g.id}`} className="text-small text-ink-2 underline-offset-2 hover:text-ink hover:underline">
                Course
              </Link>
            )}
          </div>
          <ul className="divide-y divide-line rounded-[12px] border border-line bg-surface">
            {g.tiles
              .filter((t) => t.entry?.view.phase !== "not-built")
              .map((t) => (
                <UnitRowLite key={t.key} tile={t} />
              ))}
            <NotBuilt tiles={g.tiles.filter((t) => t.entry?.view.phase === "not-built")} />
          </ul>
        </section>
      ))}
    </div>
  );
}
