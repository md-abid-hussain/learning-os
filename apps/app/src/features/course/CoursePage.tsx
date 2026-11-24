import { useLiveQuery } from "dexie-react-hooks";
import { Link, useParams } from "react-router";
import { Reveal, SpotlightCard } from "@/components/fx";
import { StubPage } from "@/components/StubPage";
import { Button } from "@/components/ui/button";
import { db } from "@/data/db";
import { conceptRows, continueTarget, packLevel, secureCount } from "@/features/study/lib/overview";
import { conceptActionPath, packBase } from "@/features/study/lib/paths";
import { useAllPacks } from "@/features/study/lib/usePacks";
import { loadStudyState } from "@/features/study/lib/learner";
import { packKeyFor } from "@/features/study/lib/store";
import { useStudyDeps, useUid } from "@/features/study/lib/useStudyDeps";
import { MasteryMeter } from "@/features/study/ui/MasteryMeter";
import { useTitle } from "@/lib/useTitle";
import { useEffect, useState } from "react";
import type { PackState } from "@learning-os/learner-model";

/** A course: its units with mastery, and where to continue. The outline editor and roadmap (P3) and the Tutor tab (P6) extend this page. */
export function Component() {
  const { courseId = "" } = useParams();
  if (courseId === "new") return <StubPage title="New course" blurb="Reading a syllabus into an editable outline and roadmap, then building the units in the background." owner="the syllabus package" />;
  return <CourseView courseId={courseId} />;
}

function CourseView({ courseId }: { courseId: string }) {
  const course = useLiveQuery(async () => (await db.courses.get(courseId)) ?? null, [courseId]);
  const packs = useAllPacks();
  const deps = useStudyDeps();
  const uid = useUid();
  const [states, setStates] = useState<Record<string, PackState>>({});
  useTitle(course?.title ?? "Course");
  const units = (packs ?? []).filter((p) => p.row.courseId === courseId);

  useEffect(() => {
    let live = true;
    void Promise.all(units.map(async (u) => [u.pack.id, await loadStudyState(packKeyFor(uid, u.pack.id), deps)] as const)).then((all) => live && setStates(Object.fromEntries(all)));
    return () => {
      live = false;
    };
    // The unit list identity changes with every live query read; its ids are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units.map((u) => u.pack.id).join(","), deps, uid]);

  if (course === undefined || packs === undefined) return null;
  if (course === null) {
    return (
      <div className="flex max-w-[720px] flex-col items-start gap-4 pt-6">
        <h1 className="font-serif text-h2">That course is not on this device</h1>
        <Button asChild>
          <Link to="/">Back to Home</Link>
        </Button>
      </div>
    );
  }
  const now = Date.now();
  return (
    <div className="flex flex-col gap-8">
      <Reveal as="header" className="flex flex-col gap-2">
        <h1 className="font-serif text-h2 sm:text-h1">{course.title}</h1>
        <p className="text-body text-ink-2">
          {units.length} {units.length === 1 ? "unit" : "units"}
        </p>
        <label className="flex items-center gap-3 text-small text-ink-2">
          Exam date
          <input
            type="date"
            value={course.examAt ? new Date(course.examAt - new Date(course.examAt).getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : ""}
            onChange={(e) => {
              const [y, m, d] = e.target.value.split("-").map(Number);
              void db.courses.update(courseId, { examAt: e.target.value ? new Date(y!, m! - 1, d!, 9).getTime() : undefined, updatedAt: Date.now() });
            }}
            className="h-10 rounded-control border border-line bg-surface px-3 text-ink"
          />
        </label>
      </Reveal>
      <div className="grid gap-4 sm:grid-cols-2">
        {units.map(({ pack }) => {
          const state = states[pack.id];
          const rows = state ? conceptRows(pack, state, now) : [];
          const target = state ? continueTarget(pack, state, now) : null;
          return (
            <SpotlightCard key={pack.id} className="flex flex-col gap-3">
              <h2 className="font-serif text-[26px] leading-8">{pack.title}</h2>
              {state && <MasteryMeter level={packLevel(rows)} />}
              <p className="text-small text-ink-2">
                {state ? `${secureCount(rows)} of ${rows.length} concepts secure` : `${pack.concepts.length} concepts`}
              </p>
              <div className="mt-auto flex gap-3 pt-2">
                <Button asChild>
                  <Link to={target ? conceptActionPath(packBase(pack.id), target.action, target.conceptId) : packBase(pack.id)}>{target?.fresh === false ? "Continue" : "Start"}</Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link to={packBase(pack.id)}>Overview</Link>
                </Button>
              </div>
            </SpotlightCard>
          );
        })}
      </div>
    </div>
  );
}
