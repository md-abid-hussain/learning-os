import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { SpotlightCard } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { db } from "@/data/db";
import { startUnitBuild } from "@/features/course/lib/unitActions";
import type { UnitPhase } from "@/features/course/lib/unitState";
import { useUnitStates, type UnitEntry } from "@/features/course/lib/useUnitStates";
import type { PackProgress } from "../lib/today";
import { packBase } from "../lib/paths";
import { useAllPacks } from "../lib/usePacks";
import { MasteryMeter } from "./MasteryMeter";

const TONE: Record<UnitPhase, "device" | "cloud" | "outline" | "neutral"> = {
  ready: "device",
  building: "cloud",
  waiting: "cloud",
  paused: "neutral",
  stopped: "outline",
  failed: "outline",
  "not-built": "neutral",
};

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

function UnitTile({ tile }: { tile: Tile }) {
  const { entry, progress } = tile;
  const view = entry?.view;
  const phase: UnitPhase = view?.phase ?? "ready";
  const opens = phase === "ready" || !!view?.openable;
  const to = progress?.base ?? (entry ? packBase(entry.packId) : undefined);
  return (
    <SpotlightCard className="flex flex-col gap-2.5">
      <div className="flex items-start justify-between gap-3">
        {opens && to ? (
          <Link to={to} className="font-serif text-[20px] leading-6 after:absolute after:inset-0">
            {tile.title}
          </Link>
        ) : (
          <span className="font-serif text-[20px] leading-6">{tile.title}</span>
        )}
        {view && phase !== "ready" && <Chip tone={TONE[phase]}>{view.chip}</Chip>}
      </div>
      {progress && (
        <>
          <MasteryMeter level={progress.level} started={progress.started} />
          <span className="text-small text-ink-2">
            {progress.secure} of {progress.total} concepts secure
          </span>
        </>
      )}
      {view && phase !== "ready" && view.line !== view.chip && <span className="text-small text-ink-2">{view.line}</span>}
      {entry && !opens && (phase === "not-built" || phase === "stopped" || phase === "failed") && (
        // Above the card's link layer, so it can be pressed.
        <div className="relative z-10 mt-auto pt-1">
          <Button size="sm" variant={phase === "not-built" ? "default" : "outline"} onClick={() => void startUnitBuild(entry.courseId, entry.courseTitle, entry.unit)}>
            {phase === "not-built" ? "Build" : phase === "stopped" ? "Resume" : "Try again"}
          </Button>
        </div>
      )}
      {entry && opens && phase === "stopped" && (
        <div className="relative z-10 mt-auto pt-1">
          <Button size="sm" variant="outline" onClick={() => void startUnitBuild(entry.courseId, entry.courseTitle, entry.unit)}>
            Resume
          </Button>
        </div>
      )}
    </SpotlightCard>
  );
}

/** The units of a course not built yet, collapsed into one line until opened: a long syllabus does not bury the units in use. */
function NotBuilt({ tiles }: { tiles: Tile[] }) {
  if (tiles.length === 0) return null;
  return (
    <details className="group rounded-card border border-line bg-surface">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-small text-ink-2 hover:text-ink pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden="true" className="size-4 transition-transform group-open:rotate-90" />
        {tiles.length === 1 ? "1 unit not built yet" : `${tiles.length} units not built yet`}
      </summary>
      <ul className="flex flex-col border-t border-line">
        {tiles.map((t) => (
          <li key={t.key} className="flex items-center justify-between gap-3 px-4 py-2 text-small [&+&]:border-t [&+&]:border-line">
            <span className="min-w-0 truncate">{t.title}</span>
            {t.entry && (
              <Button size="sm" variant="ghost" onClick={() => void startUnitBuild(t.entry!.courseId, t.entry!.courseTitle, t.entry!.unit)} aria-label={`Build ${t.title}`}>
                Build
              </Button>
            )}
          </li>
        ))}
      </ul>
    </details>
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
        <section key={g.id || "other"} aria-label={g.title} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-body font-medium">{g.title}</h3>
            {g.id && (
              <Link to={`/course/${g.id}`} className="text-small text-ink-2 underline-offset-2 hover:text-ink hover:underline">
                Course
              </Link>
            )}
          </div>
          {g.tiles.some((t) => t.entry?.view.phase !== "not-built") && (
            <div className="grid gap-3 sm:grid-cols-2 min-[1100px]:grid-cols-3">
              {g.tiles
                .filter((t) => t.entry?.view.phase !== "not-built")
                .map((t) => (
                  <UnitTile key={t.key} tile={t} />
                ))}
            </div>
          )}
          <NotBuilt tiles={g.tiles.filter((t) => t.entry?.view.phase === "not-built")} />
        </section>
      ))}
    </div>
  );
}
