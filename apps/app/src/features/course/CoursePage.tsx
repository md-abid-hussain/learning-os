import { sameText } from "./lib/syllabus";
import type { PackState } from "@learning-os/learner-model";
import { topicsToBuild, type Course } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import { db } from "@/data/db";
import { loadStudyState } from "@/features/study/lib/learner";
import { conceptRows, secureCount } from "@/features/study/lib/overview";
import { packKeyFor } from "@/features/study/lib/store";
import { useStudyDeps, useUid } from "@/features/study/lib/useStudyDeps";
import { useAllPacks } from "@/features/study/lib/usePacks";
import { useUnitStates } from "./lib/useUnitStates";
import { PackRow, UnitRow } from "./UnitRow";
import { RoadmapTrack } from "./RoadmapTrack";
import { useTitle } from "@/lib/useTitle";

const examDay = (at: number) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/**
 * A course (approved design §5): the title with a meta row and its actions, the roadmap as numbered nodes, then the units as
 * rows in one panel with their status, mastery and the one action that fits.
 */
export function Component() {
  const { courseId = "" } = useParams();
  const row = useLiveQuery(async () => (await db.courses.get(courseId)) ?? null, [courseId]);
  const packs = useAllPacks();
  const deps = useStudyDeps();
  const uid = useUid();
  const entries = useUnitStates(courseId);
  const [states, setStates] = useState<Record<string, PackState>>({});
  useTitle(row?.title ?? "Course");
  const units = useMemo(() => (packs ?? []).filter((p) => p.row.courseId === courseId), [packs, courseId]);
  const unitKey = units.map((u) => u.pack.id).join(",");

  useEffect(() => {
    let live = true;
    void Promise.all(units.map(async (u) => [u.pack.id, await loadStudyState(packKeyFor(uid, u.pack.id), deps)] as const)).then((all) => live && setStates(Object.fromEntries(all)));
    return () => {
      live = false;
    };
    // The unit list identity changes with every live read; its ids are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitKey, deps, uid]);

  if (row === undefined || packs === undefined || entries === undefined) return null;
  if (row === null) {
    return (
      <div className="flex max-w-[720px] flex-col items-start gap-4">
        <h1 className="text-h1 font-semibold">That course is not on this device</h1>
        <Button asChild>
          <Link to="/">Back to Home</Link>
        </Button>
      </div>
    );
  }
  const course: Course | undefined = row.course;
  const count = course ? course.units.length : units.length;
  const ready = course ? entries.filter((e) => e.view.phase === "ready").length : units.length;
  const allTopics = course ? course.units.reduce((n, u) => n + u.topics.length, 0) : 0;
  const pickedTopics = course ? course.units.reduce((n, u) => n + topicsToBuild(u.topics).length, 0) : 0;
  const secure = (packId: string) => {
    const pack = units.find((u) => u.pack.id === packId)?.pack;
    const state = states[packId];
    if (!pack || !state) return undefined;
    const rows = conceptRows(pack, state, Date.now());
    return { secure: secureCount(rows), total: rows.length };
  };
  const meta = [
    `${count} ${count === 1 ? "unit" : "units"}`,
    `${ready} ready`,
    row.examAt ? `Exam on ${examDay(row.examAt)}` : null,
    course?.term && !sameText(course.term, row.title) ? course.term : null,
  ].filter((m): m is string => !!m);

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="text-h1 font-semibold">{row.title}</h1>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-small text-ink-2">
            {meta.map((m) => (
              <span key={m}>{m}</span>
            ))}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-8 items-center gap-2 rounded-[8px] border border-line bg-surface px-2.5 text-small text-ink-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink">
            Exam
            <input
              type="date"
              aria-label="Exam date"
              value={row.examAt ? new Date(row.examAt - new Date(row.examAt).getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : ""}
              onChange={(e) => {
                const [y, m, d] = e.target.value.split("-").map(Number);
                void db.courses.update(courseId, { examAt: e.target.value ? new Date(y!, m! - 1, d!, 9).getTime() : undefined, updatedAt: Date.now() });
              }}
              className="h-7 bg-transparent text-small text-ink outline-none"
            />
          </label>
          <Button variant="outline" asChild>
            <Link to={`/course/${courseId}/audio`}>Listen</Link>
          </Button>
          <Button asChild>
            <Link to={`/course/${courseId}/tutor`}>Ask the tutor</Link>
          </Button>
        </div>
      </header>

      {course && entries.length > 1 && (
        <section aria-labelledby="roadmap-heading" className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="roadmap-heading" className="text-h3 font-semibold">
              Roadmap
            </h2>
            {allTopics > 0 && (
              <span className="text-caption text-ink-2">
                {pickedTopics} of {allTopics} topics picked
              </span>
            )}
          </div>
          <RoadmapTrack course={course} entries={entries} />
        </section>
      )}

      <section aria-labelledby="units-heading" className="flex flex-col gap-2.5">
        <h2 id="units-heading" className="text-h3 font-semibold">
          Units
        </h2>
        <ol className="divide-y divide-line rounded-[12px] border border-line bg-surface">
          {course
            ? entries.map((entry, i) => <UnitRow key={entry.unit.id} entry={entry} index={i} pack={units.find((u) => u.pack.id === entry.packId)?.pack} secure={secure(entry.packId)} />)
            : units.map(({ pack }, i) => <PackRow key={pack.id} pack={pack} index={i} secure={secure(pack.id)} />)}
        </ol>
      </section>
    </div>
  );
}
