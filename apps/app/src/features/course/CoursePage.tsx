import { sameText } from "./lib/syllabus";
import type { PackState } from "@learning-os/learner-model";
import type { Course, Pack } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { Reveal, SpotlightCard } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { db } from "@/data/db";
import { loadStudyState } from "@/features/study/lib/learner";
import { UnitStartButton } from "@/features/study/ui/UnitStartButton";
import { conceptRows, packLevel, secureCount } from "@/features/study/lib/overview";
import { packBase } from "@/features/study/lib/paths";
import { packKeyFor } from "@/features/study/lib/store";
import { useStudyDeps, useUid } from "@/features/study/lib/useStudyDeps";
import { useAllPacks } from "@/features/study/lib/usePacks";
import { MasteryMeter } from "@/features/study/ui/MasteryMeter";
import { useUnitStates } from "./lib/useUnitStates";
import { UnitCard } from "./UnitCard";
import { RoadmapTrack } from "./RoadmapTrack";
import { useTitle } from "@/lib/useTitle";

/** A course: its roadmap, its units with their build status and mastery, and where to continue. The Tutor tab (P6) extends this page. */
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
      <div className="flex max-w-[720px] flex-col items-start gap-4 pt-6">
        <h1 className="font-serif text-h2">That course is not on this device</h1>
        <Button asChild>
          <Link to="/">Back to Home</Link>
        </Button>
      </div>
    );
  }
  const course: Course | undefined = row.course;
  const count = course ? course.units.length : units.length;

  return (
    <div className="flex flex-col gap-8">
      <Reveal as="header" className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-2">
          <h1 className="font-serif text-h2 sm:text-h1">{row.title}</h1>
          <p className="text-body text-ink-2">
            {count} {count === 1 ? "unit" : "units"}
            {course?.term && !sameText(course.term, row.title) ? ` · ${course.term}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex h-11 items-center gap-2.5 rounded-control border border-line bg-surface px-3.5 text-small text-ink-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:[outline-color:var(--cloud)]">
            Exam
            <input
              type="date"
              aria-label="Exam date"
              value={row.examAt ? new Date(row.examAt - new Date(row.examAt).getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : ""}
              onChange={(e) => {
                const [y, m, d] = e.target.value.split("-").map(Number);
                void db.courses.update(courseId, { examAt: e.target.value ? new Date(y!, m! - 1, d!, 9).getTime() : undefined, updatedAt: Date.now() });
              }}
              className="h-11 bg-transparent text-ink outline-none"
            />
          </label>
          <Button variant="outline" asChild>
            <Link to={`/course/${courseId}/audio`}>Listen</Link>
          </Button>
          <Button asChild>
            <Link to={`/course/${courseId}/tutor`}>Ask the tutor</Link>
          </Button>
        </div>
      </Reveal>

      {course && entries.length > 1 && (
        <Reveal index={1} as="section" aria-label="Roadmap" className="flex flex-col gap-3">
          <h2 className="text-small font-medium uppercase tracking-wide text-ink-2">Roadmap</h2>
          <RoadmapTrack
            course={course}
            entries={entries}
            secure={(packId) => {
              const pack = units.find((u) => u.pack.id === packId)?.pack;
              const state = states[packId];
              if (!pack || !state) return undefined;
              const rows = conceptRows(pack, state, Date.now());
              return { secure: secureCount(rows), total: rows.length };
            }}
          />
        </Reveal>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {course
          ? (entries ?? []).map((entry) => {
              const pack = units.find((u) => u.pack.id === entry.packId)?.pack;
              return (
                <div key={entry.unit.id} id={`unit-${entry.unit.id}`} className="scroll-mt-24">
                  <UnitCard entry={entry} pack={pack} state={pack ? states[pack.id] : undefined} />
                </div>
              );
            })
          : units.map(({ pack }) => <SeededUnitCard key={pack.id} pack={pack} state={states[pack.id]} />)}
      </div>
    </div>
  );
}

/** A unit of a course that came with packs and no syllabus (a sample): its mastery and where to continue. */
function SeededUnitCard({ pack, state }: { pack: Pack; state?: PackState }) {
  const rows = state ? conceptRows(pack, state, Date.now()) : [];
  return (
    <SpotlightCard className="flex flex-col gap-3">
      <h2 className="font-serif text-[22px] leading-7">{pack.title}</h2>
      {state && (
        <>
          <MasteryMeter level={packLevel(rows)} />
          <p className="text-small text-ink-2">
            {secureCount(rows)} of {rows.length} concepts secure
          </p>
        </>
      )}
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        <UnitStartButton pack={pack} />
        <Button variant="outline" asChild>
          <Link to={packBase(pack.id)}>Overview</Link>
        </Button>
      </div>
    </SpotlightCard>
  );
}
