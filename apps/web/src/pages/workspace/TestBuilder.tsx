import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import type { Pack } from "@learning-os/schema";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { announce } from "@/lib/live";
import { useOverlay } from "@/lib/useOverlay";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { createTest } from "@/exam/tests";
import { KIND_LABEL, KINDS, autoPlan, bank, clampPlan, estimateMinutes, pickQuestions, planTotal, type Kind, type Plan } from "@/exam/select";
import { getPackRepository, usePackList } from "@/packs/store";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { listBatches, type BatchRow } from "@/workspace/groups";
import { groupMessage, useLoad } from "@/workspace/useLoad";
import { useGroup } from "@/workspace/useGroup";
import { Page, PageHead } from "../Page";

const DAY = 86_400_000;
/** The value of a `datetime-local` field for a time (in the person's own time zone). */
const local = (ms: number) => {
  const d = new Date(ms);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

/** Test builder (S4.5): pick questions from a published pack's bank by concept and kind, then schedule the test for batches. */
export function TestBuilder() {
  useTitle("New test");
  const navigate = useNavigate();
  const { db, person, workspace } = useGroup();
  const { workspace: wsState } = useWorkspace();
  const overlay = useOverlay("schedule");
  const { load: packsLoad } = usePackList(wsState);
  const published = useMemo(() => (packsLoad.status === "ready" ? packsLoad.value.filter((p) => p.origin === "cloud") : []), [packsLoad]);
  const batches = useLoad(() => (db ? listBatches(db, workspace.id) : Promise.resolve([] as BatchRow[])), `batches:${workspace.id}`);
  const batchList = batches.load.status === "ready" ? batches.load.value : [];

  const [packId, setPackId] = useState("");
  const summary = published.find((p) => p.packId === (packId || published[0]?.packId));
  const [pack, setPack] = useState<{ key: string; pack: Pack | null } | null>(null);
  const packKey = summary ? `${summary.packId}@${summary.version}` : "";
  useEffect(() => {
    if (!summary) return;
    let live = true;
    void getPackRepository()
      .get(workspace.id, summary.packId, summary.version)
      .then((stored) => live && setPack({ key: packKey, pack: stored?.pack ?? null }));
    return () => {
      live = false;
    };
  }, [packKey, summary, workspace.id]);
  const questions = useMemo(() => (pack?.key === packKey ? (pack.pack?.questions ?? []) : []), [pack, packKey]);
  const concepts = pack?.key === packKey ? (pack.pack?.concepts ?? []) : [];
  const have = useMemo(() => bank(questions), [questions]);

  const [plan, setPlan] = useState<Plan>({});
  const [title, setTitle] = useState("");
  const [total, setTotal] = useState("10");
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setPlan({});
  }, [packKey]);

  const picked = useMemo(() => pickQuestions(questions, plan), [questions, plan]);
  const count = planTotal(clampPlan(questions, plan));
  const minutes = estimateMinutes(picked);
  const rows = concepts.filter((c) => have.has(c.id));

  const setCount = (concept: string, kind: Kind, raw: string) => {
    const n = raw === "" ? 0 : Math.max(0, Math.floor(Number(raw)));
    setPlan((p) => ({ ...p, [concept]: { ...p[concept], [kind]: Number.isFinite(n) ? n : 0 } }));
  };
  const overBank = (concept: string, kind: Kind) => (plan[concept]?.[kind] ?? 0) > (have.get(concept)?.[kind] ?? 0);

  // The schedule dialog.
  const [chosen, setChosen] = useState<string[]>([]);
  const [opens, setOpens] = useState(() => local(Date.now() + 60 * 60_000));
  const [closes, setCloses] = useState(() => local(Date.now() + 2 * DAY));
  const [duration, setDuration] = useState("");
  const [results, setResults] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const effectiveTitle = title.trim() || (summary ? `${summary.title} test` : "Test");
  const durationValue = duration === "" ? Math.max(minutes, 5) : Math.floor(Number(duration));

  async function schedule() {
    if (!db || !summary || picked.length === 0 || chosen.length === 0) return;
    const opensAt = new Date(opens).getTime();
    const closesAt = new Date(closes).getTime();
    if (!(opensAt < closesAt)) return setError("The test has to close after it opens.");
    if (!(durationValue >= 1 && durationValue <= 600)) return setError("Give the test between 1 and 600 minutes.");
    setBusy(true);
    setError(null);
    try {
      await createTest(db, person, workspace.id, {
        title: effectiveTitle,
        packId: summary.packId,
        version: summary.version,
        batchIds: chosen,
        questionIds: picked.map((q) => q.id),
        opensAt,
        closesAt,
        durationMinutes: durationValue,
        showResults: results,
      });
      const message = `${effectiveTitle} scheduled. It downloads to learners' devices before it opens.`;
      toast(message);
      announce(message);
      navigate(`/w/${workspace.id}/tests`);
    } catch (e) {
      setError(groupMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page width="wide">
      <nav aria-label="Breadcrumb" className="text-caption text-muted-foreground">
        <Link to={`/w/${workspace.id}/tests`} className="underline-offset-2 hover:underline">Tests</Link> / New test
      </nav>
      <PageHead
        title={effectiveTitle}
        sub={summary ? `${summary.title} · version ${summary.version}` : undefined}
        action={
          <Button
            onClick={() => {
              setShown(true);
              if (count > 0) overlay.setOpen(true);
            }}
            disabled={!summary}
            className="pointer-coarse:h-11"
          >
            Schedule…
          </Button>
        }
      />

      {packsLoad.status === "ready" && published.length === 0 && (
        <Alert variant="neutral" role="status">
          <AlertTitle>Publish a pack first</AlertTitle>
          <AlertDescription className="text-foreground">A test is built from a published pack's question bank. Publish one from the Library, then come back.</AlertDescription>
        </Alert>
      )}
      {packsLoad.status === "loading" && <Skeleton className="h-24 w-full" aria-hidden />}

      {summary && (
        <div className="grid gap-6 min-[880px]:grid-cols-[1fr_320px]">
          <section className="space-y-4 rounded-lg border bg-card p-4" aria-labelledby="questions-h">
            <div>
              <h2 id="questions-h" className="font-display text-title-s font-semibold">Questions</h2>
              <p className="text-body text-muted-foreground">Pick concepts and a mix; questions come from the pack's question bank, so the test works offline.</p>
            </div>
            <div className="grid gap-4 min-[600px]:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="test-pack">Pack</FieldLabel>
                <select id="test-pack" value={summary.packId} onChange={(e) => setPackId(e.target.value)} className="h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11">
                  {published.map((p) => (
                    <option key={p.packId} value={p.packId}>
                      {p.title} (v{p.version})
                    </option>
                  ))}
                </select>
              </Field>
              <Field>
                <FieldLabel htmlFor="test-title">Title</FieldLabel>
                <Input id="test-title" value={title} placeholder={`${summary.title} test`} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
              </Field>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <Field className="w-40">
                <FieldLabel htmlFor="test-total">Spread across concepts</FieldLabel>
                <Input id="test-total" inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value.replace(/\D/g, ""))} />
              </Field>
              <Button variant="outline" onClick={() => setPlan(autoPlan(questions, Number(total) || 0))} className="pointer-coarse:h-11">
                Choose for me
              </Button>
              <Button variant="ghost" onClick={() => setPlan({})} className="pointer-coarse:h-11">Clear</Button>
            </div>
            <div tabIndex={0} role="region" aria-label="Questions per concept" className="max-w-full overflow-x-auto rounded-md border focus-visible:ring-2 focus-visible:ring-ring">
              <table className="w-full text-body">
                <thead className="sticky top-0 bg-muted text-left">
                  <tr>
                    <th scope="col" className="p-2 font-medium">Concept</th>
                    {KINDS.map((k) => (
                      <th key={k} scope="col" className="p-2 text-right font-medium">{KIND_LABEL[k]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id} className="border-t">
                      <th scope="row" className="p-2 text-left font-normal">{c.title}</th>
                      {KINDS.map((k) => {
                        const max = have.get(c.id)![k];
                        const bad = overBank(c.id, k);
                        return (
                          <td key={k} className="p-2 text-right align-top">
                            <Input
                              type="number"
                              min={0}
                              inputMode="numeric"
                              aria-label={`${c.title}, ${KIND_LABEL[k]} count`}
                              aria-invalid={bad || undefined}
                              aria-describedby={bad ? `over-${c.id}-${k}` : undefined}
                              disabled={max === 0}
                              value={plan[c.id]?.[k] ?? 0}
                              onChange={(e) => setCount(c.id, k, e.target.value)}
                              className={cn("ml-auto w-16 text-right pointer-coarse:h-11", bad && "border-destructive")}
                            />
                            {bad && <span id={`over-${c.id}-${k}`} className="block text-caption text-destructive">Only {max} in the question bank</span>}
                            {!bad && max > 0 && <span className="block text-caption text-muted-foreground">of {max}</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-body font-medium" aria-live="polite">
              {count === 0 ? "0 questions" : `${count} ${count === 1 ? "question" : "questions"} · about ${minutes} minutes`}
            </p>
            {shown && count === 0 && <p role="alert" className="text-caption text-destructive">Add at least one question.</p>}
          </section>

          <aside className="space-y-3 self-start rounded-lg border bg-card p-4" aria-labelledby="grading-h">
            <h2 id="grading-h" className="font-display text-title-s font-semibold">Grading</h2>
            <p className="text-body text-muted-foreground">
              Multiple-choice and numeric answers are marked exactly, with no AI. Written answers get a provisional mark on each learner's device, and you confirm every mark that counts before results are released.
            </p>
          </aside>
        </div>
      )}

      <Dialog open={overlay.open} onOpenChange={(open) => !busy && overlay.setOpen(open)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void schedule();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>Schedule {effectiveTitle}</DialogTitle>
              <DialogDescription>Learners in the batches you choose get the test on their devices before it opens.</DialogDescription>
            </DialogHeader>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-body font-medium">Batches</legend>
              {batchList.map((b) => (
                <label key={b.id} className="flex items-center gap-3 rounded-lg border p-3 pointer-coarse:min-h-11">
                  <input type="checkbox" checked={chosen.includes(b.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, b.id] : c.filter((x) => x !== b.id)))} className="size-4" />
                  <span className="text-body">{b.name}</span>
                </label>
              ))}
              {batches.load.status === "ready" && batchList.length === 0 && <p className="text-body text-muted-foreground">Create a batch on the Batches screen first.</p>}
            </fieldset>
            <div className="grid gap-4 min-[600px]:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="test-opens">Opens</FieldLabel>
                <Input id="test-opens" type="datetime-local" value={opens} onChange={(e) => setOpens(e.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="test-closes">Closes</FieldLabel>
                <Input id="test-closes" type="datetime-local" value={closes} onChange={(e) => setCloses(e.target.value)} />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="test-duration">Duration (minutes)</FieldLabel>
              <Input id="test-duration" inputMode="numeric" value={duration} placeholder={String(Math.max(minutes, 5))} onChange={(e) => setDuration(e.target.value.replace(/\D/g, ""))} className="w-32" />
            </Field>
            <label className="flex items-center gap-3 pointer-coarse:min-h-11">
              <input type="checkbox" checked={results} onChange={(e) => setResults(e.target.checked)} className="size-4" />
              <span className="text-body">Show results to learners after the window closes</span>
            </label>
            {error && (
              <Alert variant="destructive" role="alert">
                <AlertDescription className="text-foreground">{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => overlay.setOpen(false)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy || chosen.length === 0}>
                {chosen.length > 0 ? `Schedule for ${chosen.length} ${chosen.length === 1 ? "batch" : "batches"}` : "Schedule"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
