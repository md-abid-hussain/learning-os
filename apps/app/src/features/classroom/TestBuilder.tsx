import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import type { Pack } from "@learning-os/schema";
import { Reveal } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { db as device } from "@/data/db";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { createTest } from "./exam/tests";
import { KIND_LABEL, KINDS, autoPlan, bank, clampPlan, estimateMinutes, pickQuestions, planTotal, type Kind, type Plan } from "./exam/select";
import { everyoneBatch, usePerson } from "./lib/classes";
import { listAssignable, publishUnit } from "./lib/classPacks";
import { groupMessage } from "./lib/useLoad";
import { Select } from "./ui/Select";

const DAY = 86_400_000;
/** The value of a datetime-local field for a time, in the person's own time zone. */
const local = (ms: number) => {
  const d = new Date(ms);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const input = "h-10 rounded-control border border-line bg-surface px-3 text-small text-ink";

/** Build a test from the question bank of one of my units, then schedule it for the whole class. The unit is published to the class first if it is not there yet. */
export function Component() {
  useTitle("New test");
  const [params] = useSearchParams();
  const classId = params.get("c") ?? "";
  const navigate = useNavigate();
  const { db, person } = usePerson();
  const assignable = useLiveQuery(() => listAssignable(), []);
  const [packId, setPackId] = useState("");
  const current = packId || assignable?.[0]?.packId || "";
  const unit = assignable?.find((a) => a.packId === current);
  const [pack, setPack] = useState<{ id: string; pack: Pack | null } | null>(null);
  useEffect(() => {
    if (!current) return;
    let live = true;
    void device.packs.get(current).then((row) => live && setPack({ id: current, pack: (row?.pack as Pack | undefined) ?? null }));
    return () => {
      live = false;
    };
  }, [current]);
  const questions = useMemo(() => (pack?.id === current ? (pack.pack?.questions ?? []) : []), [pack, current]);
  const concepts = pack?.id === current ? (pack.pack?.concepts ?? []) : [];
  const have = useMemo(() => bank(questions), [questions]);
  const [plan, setPlan] = useState<Plan>({});
  const [title, setTitle] = useState("");
  const [total, setTotal] = useState("10");
  const [opens, setOpens] = useState(() => local(Date.now() + 60 * 60_000));
  const [closes, setCloses] = useState(() => local(Date.now() + 2 * DAY));
  const [duration, setDuration] = useState("");
  const [results, setResults] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setPlan({}), [current]);

  const picked = useMemo(() => pickQuestions(questions, plan), [questions, plan]);
  const count = planTotal(clampPlan(questions, plan));
  const minutes = estimateMinutes(picked);
  const rows = concepts.filter((c) => have.has(c.id));
  const effectiveTitle = title.trim() || (unit ? `${unit.title} test` : "Test");
  const durationValue = duration === "" ? Math.max(minutes, 5) : Math.floor(Number(duration));
  const setCount = (concept: string, kind: Kind, raw: string) => {
    const n = raw === "" ? 0 : Math.max(0, Math.floor(Number(raw)));
    setPlan((p) => ({ ...p, [concept]: { ...p[concept], [kind]: Number.isFinite(n) ? n : 0 } }));
  };

  async function schedule() {
    if (!db || !unit || picked.length === 0) return;
    const opensAt = new Date(opens).getTime();
    const closesAt = new Date(closes).getTime();
    if (!(opensAt < closesAt)) return setError("The test has to close after it opens.");
    if (!(durationValue >= 1 && durationValue <= 600)) return setError("Give the test between 1 and 600 minutes.");
    setBusy(true);
    setError(null);
    try {
      const batch = await everyoneBatch(db, classId);
      if (!batch) return setError("This class has no learners group yet. Open the class once more and try again.");
      // The test names a published version, so the unit goes to the class first (without assigning it).
      const version = await publishUnit(db, person, classId, unit.packId, batch.id);
      await createTest(db, person, classId, {
        title: effectiveTitle,
        packId: unit.packId,
        version,
        batchIds: [batch.id],
        questionIds: picked.map((q) => q.id),
        opensAt,
        closesAt,
        durationMinutes: durationValue,
        showResults: results,
      });
      toast("Test scheduled. It downloads to learners' devices before it opens.");
      navigate(`/classroom?c=${classId}`);
    } catch (e) {
      setError(groupMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!classId) return <div className="pt-6"><h1 className="sr-only">New test</h1><p className="text-body text-ink-2">Open a class first. <Link to="/classroom" className="underline">Classroom</Link></p></div>;
  return (
    <div className="touch-44 flex max-w-[860px] flex-col gap-6">
      <Reveal as="header" className="flex flex-col gap-2">
        <Link to={`/classroom?c=${classId}`} className="text-small text-ink-2 underline-offset-2 hover:underline">Back to the class</Link>
        <h1 className="font-serif text-h3 sm:text-h2">{effectiveTitle}</h1>
      </Reveal>
      {assignable && assignable.length === 0 && <p className="text-body text-ink-2">A test is built from a unit of one of your courses. <Link to="/course/new" className="underline">Make a course</Link> first.</p>}
      {unit && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-caption text-ink-2">
              Unit
              <Select value={current} onChange={(e) => setPackId(e.target.value)} className="w-72 max-w-full">
                {assignable!.map((a) => (
                  <option key={a.packId} value={a.packId}>
                    {a.courseTitle}: {a.unitIndex}. {a.title}
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-caption text-ink-2">
              Title
              <input value={title} maxLength={120} placeholder="Title (optional)" onChange={(e) => setTitle(e.target.value)} className={cn(input, "w-64 max-w-full")} />
            </label>
          </div>
          <section className="flex flex-col gap-3" aria-labelledby="q-h">
            <h2 id="q-h" className="font-serif text-h3">Questions</h2>
            <p className="text-small text-ink-2">Pick a mix per concept. Questions come from the unit's question bank, so the test works offline.</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-caption text-ink-2">
                Spread across concepts
                <input inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value.replace(/\D/g, ""))} className={cn(input, "w-24")} />
              </label>
              <Button size="sm" variant="outline" onClick={() => setPlan(autoPlan(questions, Number(total) || 0))}>Choose for me</Button>
              <Button size="sm" variant="ghost" onClick={() => setPlan({})}>Clear</Button>
            </div>
            <div tabIndex={0} role="region" aria-label="Questions per concept" className="max-w-full overflow-x-auto rounded-card border border-line bg-surface">
              <table className="w-full text-small">
                <thead className="bg-surface-2 text-left">
                  <tr>
                    <th scope="col" className="p-2 font-medium">Concept</th>
                    {KINDS.map((k) => (
                      <th key={k} scope="col" className="p-2 text-right font-medium">{KIND_LABEL[k]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id} className="border-t border-line">
                      <th scope="row" className="p-2 text-left font-normal">{c.title}</th>
                      {KINDS.map((k) => {
                        const max = have.get(c.id)![k];
                        const bad = (plan[c.id]?.[k] ?? 0) > max;
                        return (
                          <td key={k} className="p-2 text-right align-top">
                            <input
                              type="number"
                              min={0}
                              aria-label={`${c.title}, ${KIND_LABEL[k]} count`}
                              aria-invalid={bad || undefined}
                              disabled={max === 0}
                              value={plan[c.id]?.[k] ?? 0}
                              onChange={(e) => setCount(c.id, k, e.target.value)}
                              className={cn(input, "ml-auto h-9 w-16 text-right disabled:opacity-40", bad && "border-danger")}
                            />
                            <span className={cn("block text-caption", bad ? "text-danger" : "text-ink-2")}>{bad ? `Only ${max}` : max > 0 ? `of ${max}` : ""}</span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-small font-medium" aria-live="polite">{count === 0 ? "0 questions" : `${count} ${count === 1 ? "question" : "questions"} · about ${minutes} minutes`}</p>
          </section>
          <section className="flex flex-col gap-3" aria-labelledby="s-h">
            <h2 id="s-h" className="font-serif text-h3">Schedule</h2>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-caption text-ink-2">
                Opens
                <input type="datetime-local" value={opens} onChange={(e) => setOpens(e.target.value)} className={input} />
              </label>
              <label className="flex flex-col gap-1 text-caption text-ink-2">
                Closes
                <input type="datetime-local" value={closes} onChange={(e) => setCloses(e.target.value)} className={input} />
              </label>
              <label className="flex flex-col gap-1 text-caption text-ink-2">
                Minutes
                <input inputMode="numeric" value={duration} placeholder={String(Math.max(minutes, 5))} onChange={(e) => setDuration(e.target.value.replace(/\D/g, ""))} className={cn(input, "w-24")} />
              </label>
            </div>
            <label className="flex min-h-10 items-center gap-3 text-small">
              <input type="checkbox" checked={results} onChange={(e) => setResults(e.target.checked)} className="size-4" />
              Show results to learners after the window closes
            </label>
            <p className="text-small text-ink-2">Multiple-choice and numeric answers are marked exactly, with no AI. Written answers get a provisional mark on each learner's device, and you confirm every mark that counts before results are released.</p>
            {error && <p role="alert" className="text-small text-danger">{error}</p>}
            <div>
              <Button onClick={() => void schedule()} disabled={busy || count === 0 || !db}>
                {busy ? "Scheduling" : "Schedule for the class"}
              </Button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
