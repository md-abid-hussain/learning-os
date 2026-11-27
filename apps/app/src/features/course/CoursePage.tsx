import { sameText } from "./lib/syllabus";
import { buildJobId } from "./lib/jobId";
import type { PackState } from "@learning-os/learner-model";
import type { Course, FlowBlock, Unit } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Reveal, ShimmerLines, SpotlightCard } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { db } from "@/data/db";
import { CloudUnreachable } from "@/components/ui/cloud-unreachable";
import { friendlyError, isCloudRefusal } from "@/jobs/labels";
import { loadStudyState } from "@/features/study/lib/learner";
import { UnitStartButton } from "@/features/study/ui/UnitStartButton";
import { conceptRows, packLevel, secureCount } from "@/features/study/lib/overview";
import { packBase } from "@/features/study/lib/paths";
import { packKeyFor } from "@/features/study/lib/store";
import { useStudyDeps, useUid } from "@/features/study/lib/useStudyDeps";
import { useAllPacks } from "@/features/study/lib/usePacks";
import { MasteryMeter } from "@/features/study/ui/MasteryMeter";
import { getJobs } from "@/jobs/runtime";
import { useActiveJobs } from "@/jobs/hooks";
import { jobFraction } from "@/jobs/labels";
import { buildSteps } from "./lib/steps";
import { useTitle } from "@/lib/useTitle";

const FlowView = lazy(() => import("@/visuals/blocks/FlowView"));

const STATUS_LABEL: Record<Unit["status"], string> = { outline: "Not built", queued: "Waiting to build", building: "Building", ready: "Ready", failed: "Stopped" };

/** A course: its roadmap, its units with their build status and mastery, and where to continue. The Tutor tab (P6) extends this page. */
export function Component() {
  const { courseId = "" } = useParams();
  const row = useLiveQuery(async () => (await db.courses.get(courseId)) ?? null, [courseId]);
  const packs = useAllPacks();
  const deps = useStudyDeps();
  const uid = useUid();
  const jobs = useActiveJobs() ?? [];
  const navigate = useNavigate();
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

  if (row === undefined || packs === undefined) return null;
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
  const now = Date.now();
  const build = (unit: Unit) =>
    getJobs().enqueue({ id: buildJobId(courseId, unit.id, now), kind: "unit.build", where: "cloud", params: { courseId, unitId: unit.id, title: `${row.title}: ${unit.title}` } });

  // Units to show: a syllabus course lists its own units (built or not); a seeded course lists the packs on this device.
  const items: { key: string; title: string; unit?: Unit; packId?: string; order: number }[] = course
    ? course.units.map((u) => ({ key: u.id, title: u.title, unit: u, packId: u.packId, order: u.order }))
    : units.map((u) => ({ key: u.pack.id, title: u.pack.title, packId: u.pack.id, order: u.row.unitIndex }));

  return (
    <div className="flex flex-col gap-8">
      <Reveal as="header" className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-2">
          <h1 className="font-serif text-h2 sm:text-h1">{row.title}</h1>
          <p className="text-body text-ink-2">
            {items.length} {items.length === 1 ? "unit" : "units"}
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

      {course?.roadmap?.type === "flow" && (
        <Reveal index={1} as="section" aria-label="Roadmap" className="flex flex-col gap-3">
          <h2 className="text-small font-medium uppercase tracking-wide text-ink-2">Roadmap</h2>
          <Suspense fallback={<ShimmerLines lines={4} />}>
            <FlowView block={withStatus(course.roadmap, course.units)} height={Math.min(480, 140 + course.units.length * 40)} onOpen={(_id, unitId) => {
              const u = course.units.find((x) => x.id === unitId);
              if (u?.packId) navigate(packBase(u.packId));
            }} />
          </Suspense>
        </Reveal>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {items
          .sort((a, b) => a.order - b.order)
          .map((item) => {
            const pack = units.find((u) => u.pack.id === item.packId)?.pack;
            const state = item.packId ? states[item.packId] : undefined;
            const rows = pack && state ? conceptRows(pack, state, now) : [];
            const job = jobs.find((j) => j.params.courseId === courseId && j.params.unitId === item.unit?.id);
            const status = item.unit?.status ?? "ready";
            return (
              <SpotlightCard key={item.key} className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-serif text-[26px] leading-8">{item.title}</h2>
                  {item.unit && <Chip tone={status === "ready" ? "device" : status === "failed" ? "outline" : "cloud"}>{STATUS_LABEL[status]}</Chip>}
                </div>
                {item.unit?.weeks && <p className="text-small text-ink-2">{item.unit.weeks}</p>}
                {pack && state && (
                  <>
                    <MasteryMeter level={packLevel(rows)} />
                    <p className="text-small text-ink-2">
                      {secureCount(rows)} of {rows.length} concepts secure
                    </p>
                  </>
                )}
                {job && (
                  <div role="progressbar" aria-label={`Building ${item.title}`} aria-valuenow={Math.round(jobFraction(job) * 100)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 rounded-full bg-surface-2">
                    <div className="h-1.5 rounded-full bg-ink transition-[width]" style={{ width: `${jobFraction(job) * 100}%` }} />
                  </div>
                )}
                {job && <BuildSteps label={job.progress.label} paused={job.state === "paused"} />}
                {item.unit?.error && status === "failed" && (isCloudRefusal(item.unit.error) ? <CloudUnreachable works="Your other units, cards and practice still work on this device." onRetry={() => void build(item.unit!)} /> : <p className="text-small text-danger">{friendlyError(item.unit.error)}</p>)}
                {item.unit && status !== "ready" && !pack && <OfflineNotice doing="Building a unit" then="It is queued and builds when you are back online." />}
                <div className="mt-auto flex flex-wrap gap-3 pt-2">
                  {pack && (
                    <>
                      <UnitStartButton pack={pack} />
                      <Button variant="outline" asChild>
                        <Link to={packBase(pack.id)}>Overview</Link>
                      </Button>
                    </>
                  )}
                  {item.unit && !pack && status !== "building" && status !== "queued" && !(status === "failed" && isCloudRefusal(item.unit.error)) && (
                    <Button variant={status === "failed" ? "outline" : "default"} onClick={() => void build(item.unit!)}>
                      {status === "failed" ? "Try again" : "Build this unit"}
                    </Button>
                  )}
                  {item.unit && pack && status === "ready" && (
                    <Button variant="ghost" onClick={() => void build(item.unit!)}>
                      Rebuild
                    </Button>
                  )}
                </div>
              </SpotlightCard>
            );
          })}
      </div>
    </div>
  );
}

/** The named steps of a build with what is done, what is going on and what is left (design system 5.4), and that it is safe to leave. */
function BuildSteps({ label, paused }: { label: string; paused: boolean }) {
  const steps = buildSteps(label);
  if (steps.length === 0) return label ? <p className="text-small text-ink-2">{label}</p> : null;
  return (
    <div className="flex flex-col gap-2">
      <ol aria-label="Build steps" className="flex flex-wrap gap-x-4 gap-y-1 text-caption">
        {steps.map((s) => (
          <li key={s.id} aria-current={s.state === "current" ? "step" : undefined} className={s.state === "current" ? "font-medium text-ink" : s.state === "done" ? "text-ink-2" : "text-ink-2 opacity-60"}>
            <span aria-hidden="true">{s.state === "done" ? "✓ " : s.state === "current" ? "● " : "○ "}</span>
            {s.label}
            {s.detail ? ` · ${s.detail}` : ""}
            <span className="sr-only">{s.state === "done" ? ", done" : s.state === "current" ? (paused ? ", paused" : ", in progress") : ", waiting"}</span>
          </li>
        ))}
      </ol>
      <p className="text-caption text-ink-2">You can keep working. If you close the app, it carries on from here next time.</p>
    </div>
  );
}

/** The roadmap shown with each unit's build state in its detail text. */
function withStatus(block: Extract<Course["roadmap"], { type: "flow" }> | FlowBlock, units: readonly Unit[]): FlowBlock {
  const by = new Map(units.map((u) => [u.id, u]));
  return { ...(block as FlowBlock), nodes: (block as FlowBlock).nodes.map((n) => ({ ...n, detail: [n.detail, by.get(n.id) ? STATUS_LABEL[by.get(n.id)!.status] : null].filter(Boolean).join(" · ") })) };
}
