import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { CircleCheck } from "lucide-react";
import { RunBadge } from "@/components/ai/RunBadge";
import { Markdown } from "@/components/Markdown";
import { Segmented } from "@/components/study/Segmented";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { announce } from "@/lib/live";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { buildQueue, without, type QueueItem } from "@/exam/queue";
import { validMark } from "@/exam/scoring";
import { confirmMark, listSubmissions, type SubmissionRow } from "@/exam/tests";
import { testQuestions } from "@/exam/attempt";
import { useTest } from "@/exam/useTest";
import { useAuth } from "@/auth/AuthProvider";
import { listMembers, type MemberRow } from "@/workspace/groups";
import { groupMessage, useLoad } from "@/workspace/useLoad";
import { useGroup } from "@/workspace/useGroup";
import { Page, PageHead } from "../Page";

/** Marks to confirm (S4.7): every written answer that counts, with the device's suggestion when there is one, until the teacher confirms it. */
export function TestReview() {
  const { testId = "" } = useParams();
  const { db, workspace } = useGroup();
  const { user } = useAuth();
  const loaded = useTest(workspace.id, testId, user?.uid ?? "");
  useTitle("Marks to confirm");
  const subs = useLoad(() => (db ? listSubmissions(db, workspace.id, testId) : Promise.resolve([] as SubmissionRow[])), `subs:${workspace.id}:${testId}`);
  const members = useLoad(() => (db ? listMembers(db, workspace.id) : Promise.resolve([] as MemberRow[])), `members:${workspace.id}`);

  const questions = useMemo(() => (loaded.status === "ready" ? testQuestions(loaded.pack.questions, loaded.test.questionIds) : []), [loaded]);
  const initial = useMemo(() => (subs.load.status === "ready" ? buildQueue(questions, subs.load.value) : null), [questions, subs.load]);
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    if (initial) {
      setQueue(initial);
      setCurrent(initial[0]?.id ?? null);
    }
  }, [initial]);

  const [mark, setMark] = useState<string>("");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const item = queue?.find((x) => x.id === current) ?? queue?.[0] ?? null;
  const nameOf = (uid: string) => (members.load.status === "ready" ? members.load.value.find((m) => m.uid === uid)?.displayName : undefined) ?? "A learner";
  const first = (uid: string) => nameOf(uid).split(" ")[0]!;

  useEffect(() => {
    setMark("");
    setFeedback("");
    setError(null);
  }, [item?.id]);

  // 0 to 9 pick the mark when focus is not in a text field.
  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return;
      if (/^[0-9]$/.test(e.key) && Number(e.key) <= item.max && !e.ctrlKey && !e.metaKey && !e.altKey) setMark(e.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item]);

  async function save() {
    if (!db || !item || busy) return;
    const value = Number(mark);
    if (mark === "" || !validMark(value, item.max)) return setError("Pick a mark first.");
    setBusy(true);
    setError(null);
    try {
      await confirmMark(db, workspace.id, testId, item.learnerUid, item.question.id, { mark: value, max: item.max, feedback, at: Date.now() });
      const rest = without(queue ?? [], item.id);
      setQueue(rest);
      setCurrent(rest[0]?.id ?? null);
      announce(rest.length === 0 ? "Mark confirmed. All marks confirmed." : `Mark confirmed. ${rest.length} left.`);
      setTimeout(() => headingRef.current?.focus(), 0);
    } catch (e) {
      setError(groupMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const title = loaded.status === "ready" ? loaded.test.title : "Test";

  return (
    <Page width="wide">
      <nav aria-label="Breadcrumb" className="text-caption text-muted-foreground">
        <Link to={`/w/${workspace.id}/tests`} className="underline-offset-2 hover:underline">Tests</Link> / {title} / Review
      </nav>
      <PageHead title="Marks to confirm" sub="Written answers, with a provisional mark from the learner's device when there is one. Confirm each one before results are released; multiple-choice answers are already marked." />

      {(loaded.status === "loading" || subs.load.status === "loading") && <Skeleton className="h-40 w-full" aria-hidden />}
      {loaded.status !== "loading" && loaded.status !== "ready" && (
        <Alert variant="neutral" role="status">
          <AlertTitle>The test or its pack isn't on this device</AlertTitle>
          <AlertDescription className="text-foreground">Connect to the internet and open this page again.</AlertDescription>
        </Alert>
      )}
      {subs.load.status === "error" && (
        <Alert variant="neutral" role="status">
          <AlertTitle>The answers couldn't be read</AlertTitle>
          <AlertDescription className="space-y-2 text-foreground">
            <p>{groupMessage({ code: subs.load.code })}</p>
            <Button size="sm" onClick={subs.reload}>Try again</Button>
          </AlertDescription>
        </Alert>
      )}

      {queue && queue.length === 0 && (
        <Empty className="rounded-lg border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon"><CircleCheck aria-hidden /></EmptyMedia>
            <h2 className="font-display text-title-s font-semibold">{initial && initial.length > 0 ? "All marks confirmed" : "Nothing to confirm"}</h2>
            <EmptyDescription>{initial && initial.length > 0 ? "Learners see their results when the test window closes." : "No written answers are waiting for a mark."}</EmptyDescription>
          </EmptyHeader>
          <Button asChild><Link to={`/w/${workspace.id}/tests`}>Back to Tests</Link></Button>
        </Empty>
      )}

      {queue && item && (
        <div className="grid gap-6 min-[880px]:grid-cols-[260px_1fr]">
          <ul aria-label="Answers to confirm" className="space-y-1 self-start">
            {queue.map((x) => (
              <li key={x.id}>
                <button
                  type="button"
                  aria-current={x.id === item.id ? "true" : undefined}
                  onClick={() => setCurrent(x.id)}
                  className={cn("w-full rounded-md border p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 forced-colors:border-[CanvasText]", x.id === item.id && "bg-primary-soft")}
                >
                  <span className="block text-body font-medium">{nameOf(x.learnerUid)}</span>
                  <span className="block text-caption text-muted-foreground">Q{x.number} · {x.max} {x.max === 1 ? "mark" : "marks"}</span>
                </button>
              </li>
            ))}
          </ul>

          <section className="space-y-4 rounded-lg border bg-card p-5" aria-labelledby="review-h">
            <p className="text-caption uppercase tracking-wide text-muted-foreground">Q{item.number} · {item.max} {item.max === 1 ? "mark" : "marks"} · answered by typing</p>
            <h2 id="review-h" ref={headingRef} tabIndex={-1} className="sr-only outline-none">{nameOf(item.learnerUid)}, question {item.number}</h2>
            <div className="font-serif text-reader"><Markdown>{item.question.stem}</Markdown></div>
            <div className="rounded-md border bg-muted/40 p-3">
              <p className="text-caption font-medium text-muted-foreground">{first(item.learnerUid)}'s answer</p>
              <p className="whitespace-pre-wrap break-words text-body">{item.answer}</p>
            </div>
            <details className="text-body">
              <summary className="cursor-pointer font-medium">Reference answer and rubric</summary>
              <div className="mt-2 space-y-1">
                <Markdown>{item.question.answer}</Markdown>
                <ul className="list-disc pl-5">
                  {item.question.rubric?.criteria.map((c) => (
                    <li key={c.id}>{c.description} ({c.marks})</li>
                  ))}
                </ul>
              </div>
            </details>

            {item.provisional ? (
              <div className="space-y-1">
                <p className="text-caption uppercase tracking-wide text-muted-foreground">Suggested grade</p>
                <p className="flex items-center gap-2 font-display text-title-m font-semibold">
                  {item.provisional.earned} of {item.provisional.available}
                  <RunBadge target="device" />
                </p>
                {item.provisional.feedback && <p className="text-body text-muted-foreground">{item.provisional.feedback}</p>}
                <p className="text-body text-muted-foreground">Provisional mark from the learner's device. It never counts until you confirm a mark.</p>
              </div>
            ) : (
              <p className="text-body text-muted-foreground">No provisional mark. This learner's device couldn't mark written answers, so pick the mark yourself.</p>
            )}

            <div className="space-y-2">
              <p id="mark-label" className="text-body font-medium">Your mark</p>
              {item.max <= 10 ? (
                <Segmented label="Marks" value={mark} onValueChange={(v) => { setMark(v); setError(null); }} options={Array.from({ length: item.max + 1 }, (_, i) => ({ value: String(i), label: String(i) }))} />
              ) : (
                <input aria-label="Marks" type="number" min={0} max={item.max} value={mark} onChange={(e) => setMark(e.target.value)} className="h-9 w-24 rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11" />
              )}
              <p className="text-caption text-muted-foreground">Press 0 to {Math.min(item.max, 9)}</p>
              {error && <p role="alert" className="text-caption text-destructive">{error}</p>}
            </div>
            <div className="space-y-2">
              <label htmlFor="review-feedback" className="text-body font-medium">Feedback to {first(item.learnerUid)} <span className="font-normal text-muted-foreground">(optional)</span></label>
              <Textarea
                id="review-feedback"
                rows={3}
                maxLength={1000}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    void save();
                  }
                }}
              />
            </div>
            <div className="flex justify-end">
              <Button onClick={() => void save()} disabled={busy} className="pointer-coarse:h-11">Save and next</Button>
            </div>
          </section>
        </div>
      )}
    </Page>
  );
}
