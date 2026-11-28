import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { SUMMARY, SummaryChevron } from "./SummaryChevron";
import { db as device } from "@/data/db";
import { cn } from "@/lib/utils";
import { deleteAssignment, listAssignments, listMyAssignments, oneRowPerUnit, type AssignmentRow } from "../lib/assignments";
import { assignUnits, listAssignable, packTitles, pullAssigned } from "../lib/classPacks";
import { groupMessage, useLoad } from "../lib/useLoad";
import type { ClassView } from "../ClassroomPage";
import { ProgressNotice } from "./ProgressNotice";
import { Select } from "./Select";
import { displayLocale } from "@/lib/locale";

const due = (ms: number | null) => (ms ? `Due ${new Date(ms).toLocaleDateString(displayLocale(), { day: "numeric", month: "short" })}` : "No due date");

function useAssignments(cls: ClassView, staff: boolean, tick: number) {
  const { db, membership } = cls;
  const rows = useLoad(
    () => (db ? (staff ? listAssignments(db, membership.id) : listMyAssignments(db, membership.id, membership.batchIds)) : Promise.resolve([] as AssignmentRow[])),
    `assignments:${membership.id}:${staff}:${tick}`,
  );
  const [titles, setTitles] = useState<Record<string, string>>({});
  const list = rows.load.status === "ready" ? rows.load.value : null;
  useEffect(() => {
    if (!db || !list?.length) return;
    let alive = true;
    void packTitles(db, membership.id, list.map((a) => a.packId)).then((t) => alive && setTitles(t));
    return () => {
      alive = false;
    };
  }, [db, membership.id, list]);
  return { rows, titles };
}

/** Teacher: pick units of one of my courses and give them to the class, with an optional due date. The first assign publishes the unit to the class. */
export function AssignPanel({ cls }: { cls: ClassView }) {
  const { db, person, membership } = cls;
  const [tick, setTick] = useState(0);
  const { rows, titles } = useAssignments(cls, true, tick);
  const assignable = useLiveQuery(() => listAssignable(), []);
  const courses = useMemo(() => [...new Map((assignable ?? []).map((a) => [a.courseId, a.courseTitle])).entries()], [assignable]);
  const [courseId, setCourseId] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const current = courseId || courses[0]?.[0] || "";
  const units = (assignable ?? []).filter((a) => a.courseId === current);
  const assigned = new Set(rows.load.status === "ready" ? rows.load.value.map((a) => a.packId) : []);

  async function assign() {
    if (!db || chosen.length === 0) return;
    setBusy(true);
    setProblem(null);
    try {
      const n = await assignUnits(db, person, membership.id, chosen, dueDate ? new Date(`${dueDate}T23:59:00`).getTime() : undefined);
      toast(`${n} ${n === 1 ? "unit" : "units"} assigned to the class`);
      setChosen([]);
      setDueDate("");
      setTick((t) => t + 1);
    } catch (e) {
      setProblem(groupMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function remove(a: AssignmentRow & { ids: string[] }) {
    if (!db) return;
    try {
      for (const id of a.ids) await deleteAssignment(db, membership.id, id);
      toast("Assignment removed");
      setTick((t) => t + 1);
    } catch (e) {
      toast(groupMessage(e));
    }
  }

  return (
    <section aria-labelledby="assign-h" className="flex flex-col gap-4">
      <h2 id="assign-h" className="text-h3">Assign units</h2>
      {assignable && courses.length === 0 ? (
        <p className="text-small text-ink-2">
          Build a course with units first. <Link to="/course/new" className="underline">Make a course</Link>
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-caption text-ink-2">
              Course
              <Select
                value={current}
                onChange={(e) => {
                  setCourseId(e.target.value);
                  setChosen([]);
                }}
                className="w-56 max-w-full"
              >
                {courses.map(([id, title]) => (
                  <option key={id} value={id}>
                    {title}
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-caption text-ink-2">
              Due (optional)
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="h-8 rounded-[8px] border border-line bg-surface px-3 text-small text-ink" />
            </label>
          </div>
          <fieldset className="flex flex-wrap gap-1.5">
            <legend className="sr-only">Units to assign</legend>
            {units.map((u) => {
              const on = chosen.includes(u.packId);
              const done = assigned.has(u.packId);
              return (
                <label key={u.packId} className={cn("flex h-[30px] cursor-pointer items-center gap-1.5 rounded-[7px] border px-2.5 text-small transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink", on ? "border-ink bg-surface-2 text-ink" : done ? "border-line text-ink-2 opacity-60" : "border-line text-ink hover:bg-surface-2")}>
                  <input type="checkbox" disabled={done} checked={on} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, u.packId] : c.filter((x) => x !== u.packId)))} className="sr-only" />
                  {u.unitIndex}. {u.title}{done ? ", assigned" : ""}
                </label>
              );
            })}
          </fieldset>
          <div>
            <Button size="sm" onClick={() => void assign()} disabled={busy || chosen.length === 0 || !db}>
              {busy ? "Assigning" : chosen.length > 0 ? `Assign ${chosen.length} to the class` : "Assign to the class"}
            </Button>
          </div>
          {problem && <p role="alert" className="text-small text-danger">{problem}</p>}
        </div>
      )}
      {rows.load.status === "ready" && rows.load.value.length > 0 && (
        <details className="group rounded-[12px] border border-line bg-surface">
          <summary className={SUMMARY}>
            <span className="flex items-center gap-2">
              Assigned <Chip tone="neutral">{oneRowPerUnit(rows.load.value).length}</Chip>
            </span>
            <SummaryChevron />
          </summary>
          <ul className="divide-y divide-line border-t border-line">
            {oneRowPerUnit(rows.load.value).map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-small font-medium">{titles[a.packId] ?? "A unit"}</p>
                  <p className="text-caption text-ink-2">{due(a.dueAt)}</p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => void remove(a)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {rows.load.status === "error" && <p className="text-small text-ink-2">The assignments could not be read. {groupMessage({ code: rows.load.code })}</p>}
    </section>
  );
}

/** Learner: what the teacher assigned. New units are downloaded to this device (so they work offline) into a course named after the class. */
export function MyAssignments({ cls }: { cls: ClassView }) {
  const { db, person, membership } = cls;
  const [tick, setTick] = useState(0);
  const { rows, titles } = useAssignments(cls, false, tick);
  const [state, setState] = useState<"idle" | "pulling" | "failed">("idle");
  const have = useLiveQuery(async () => new Set((await device.packs.toArray()).map((p) => p.id)), []);
  const list = rows.load.status === "ready" ? rows.load.value : null;

  useEffect(() => {
    if (!db || !list?.length) return;
    let alive = true;
    setState("pulling");
    void pullAssigned(db, person.uid, membership.id, membership.name, list).then((r) => alive && setState(r.failed ? "failed" : "idle"));
    return () => {
      alive = false;
    };
  }, [db, person.uid, membership.id, membership.name, list, tick]);

  if (rows.load.status === "loading") return <div className="h-16 animate-pulse rounded-[12px] bg-surface-2" aria-hidden />;
  if (rows.load.status === "error") return <p className="text-small text-ink-2">The assignments could not be read. {groupMessage({ code: rows.load.code })}</p>;
  if (rows.load.value.length === 0) return <p className="text-body text-ink-2">Nothing has been assigned yet. Units your teacher assigns appear here.</p>;
  return (
    <section aria-labelledby="mine-h" className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <h2 id="mine-h" className="text-h3">Assigned to you</h2>
        {state === "pulling" && <Chip tone="neutral">Getting units</Chip>}
        {state === "failed" && (
          <button type="button" onClick={() => setTick((t) => t + 1)} className="text-small underline">
            Some units did not download. Try again
          </button>
        )}
      </div>
      <ProgressNotice />
      <ul className="divide-y divide-line rounded-[12px] border border-line bg-surface">
        {oneRowPerUnit(rows.load.value).map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-2 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-small font-medium">{titles[a.packId] ?? "A unit"}</p>
              <p className="text-caption text-ink-2">{due(a.dueAt)}</p>
            </div>
            {have?.has(a.packId) ? (
              <Button asChild size="sm" variant="outline">
                <Link to={`/study/${a.packId}`}>Open</Link>
              </Button>
            ) : (
              <Chip tone="neutral">Not on this device yet</Chip>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
