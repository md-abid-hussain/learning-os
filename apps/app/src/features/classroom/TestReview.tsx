import { CircleCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { useAuth } from "@/auth/AuthProvider";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { testQuestions } from "./exam/attempt";
import { buildQueue, without, type QueueItem } from "./exam/queue";
import { validMark } from "./exam/scoring";
import { confirmMark, listSubmissions, type SubmissionRow } from "./exam/tests";
import { useTest } from "./exam/useTest";
import { usePerson } from "./lib/classes";
import { listMembers, memberLabel, type MemberRow } from "./lib/groups";
import { groupMessage, useLoad } from "./lib/useLoad";
import { toast } from "sonner";
import { SummaryChevron } from "./ui/SummaryChevron";

/** Marks to confirm: every written answer that counts, with the device's suggestion when there is one, until the teacher confirms it. */
export function Component() {
  useTitle("Marks to confirm");
  const { testId = "" } = useParams();
  const [params] = useSearchParams();
  const classId = params.get("c") ?? "";
  const { db } = usePerson();
  const { user, status: authStatus } = useAuth();
  // Not known yet after a reload: wait rather than say the test is not on this device (see `useTest`).
  const loaded = useTest(classId, testId, user?.uid ?? "", authStatus === "ready");
  const subs = useLoad(() => (db ? listSubmissions(db, classId, testId) : Promise.resolve([] as SubmissionRow[])), `subs:${classId}:${testId}`);
  const members = useLoad(() => (db ? listMembers(db, classId) : Promise.resolve([] as MemberRow[])), `members:${classId}`);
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
  const [mark, setMark] = useState("");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const item = queue?.find((x) => x.id === current) ?? queue?.[0] ?? null;
  const nameOf = (uid: string) => memberLabel(members.load.status === "ready" ? members.load.value.find((m) => m.uid === uid)?.displayName : undefined);
  const first = (uid: string) => {
    const name = members.load.status === "ready" ? members.load.value.find((m) => m.uid === uid)?.displayName : undefined;
    return name ? name.split(" ")[0]! : "The learner";
  };
  const back = `/classroom?c=${classId}`;

  useEffect(() => {
    setMark("");
    setFeedback("");
    setError(null);
  }, [item?.id]);

  async function save() {
    if (!db || !item || busy) return;
    const value = Number(mark);
    if (mark === "" || !validMark(value, item.max)) return setError("Pick a mark first.");
    setBusy(true);
    setError(null);
    try {
      await confirmMark(db, classId, testId, item.learnerUid, item.question.id, { mark: value, max: item.max, feedback, at: Date.now() });
      const rest = without(queue ?? [], item.id);
      setQueue(rest);
      setCurrent(rest[0]?.id ?? null);
      toast(rest.length === 0 ? "All marks confirmed" : `Confirmed. ${rest.length} left.`);
      setTimeout(() => headingRef.current?.focus(), 0);
    } catch (e) {
      setError(groupMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const loading = loaded.status === "loading" || subs.load.status === "loading";
  return (
    <div className="touch-44 flex max-w-[980px] flex-col gap-5">
      <header className="flex flex-col gap-2">
        <Link to={back} className="text-small text-ink-2 underline-offset-2 hover:underline">Back to the class</Link>
        <h1 className="font-serif text-h2">Marks to confirm</h1>
        <p className="text-small text-ink-2">Written answers, with a provisional mark from the learner's device when there is one. Confirm each one before results are released. Multiple-choice and numeric answers are already marked.</p>
      </header>
      {loading && <div className="h-40 animate-pulse rounded-card bg-surface-2" aria-hidden />}
      {loaded.status !== "loading" && loaded.status !== "ready" && <p className="text-small text-ink-2">The test or its unit is not on this device. Connect to the internet and open this page again.</p>}
      {subs.load.status === "error" && (
        <p className="text-small text-ink-2">The answers could not be read. {groupMessage({ code: subs.load.code })} <button type="button" className="underline" onClick={subs.reload}>Try again</button></p>
      )}
      {queue && queue.length === 0 && (
        <div className="flex flex-col items-start gap-2 rounded-card border border-line bg-surface p-5">
          <CircleCheck aria-hidden className="size-6 text-success" />
          <p className="font-medium">{initial && initial.length > 0 ? "All marks confirmed" : "Nothing to confirm"}</p>
          <p className="text-small text-ink-2">{initial && initial.length > 0 ? "Learners see their results when the test window closes." : "No written answers are waiting for a mark."}</p>
        </div>
      )}
      {queue && item && (
        <div className="grid gap-5 min-[880px]:grid-cols-[240px_1fr]">
          {/* The answer comes first in the page (on a phone it would otherwise sit under the whole queue); on a wide screen the queue is placed on its left. */}
          <section className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 min-[880px]:col-start-2 min-[880px]:row-start-1" aria-labelledby="review-h">
            <p className="text-caption uppercase tracking-wide text-ink-2">Q{item.number} · {item.max} {item.max === 1 ? "mark" : "marks"}</p>
            <h2 id="review-h" ref={headingRef} tabIndex={-1} className="sr-only outline-none">{nameOf(item.learnerUid)}, question {item.number}</h2>
            <div className="font-serif text-body"><Markdown>{item.question.stem}</Markdown></div>
            <div className="rounded-control bg-surface-2 p-3">
              <p className="text-caption font-medium text-ink-2">{first(item.learnerUid)}'s answer</p>
              <p className="whitespace-pre-wrap break-words text-small">{item.answer}</p>
            </div>
            <details className="group text-small">
              <summary className="flex cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">
                Reference answer and rubric
                <SummaryChevron />
              </summary>
              <div className="mt-2 flex flex-col gap-1">
                <Markdown>{item.question.answer}</Markdown>
                <ul className="list-disc pl-5">
                  {item.question.rubric?.criteria.map((c) => <li key={c.id}>{c.description} ({c.marks})</li>)}
                </ul>
              </div>
            </details>
            {item.provisional ? (
              <div className="flex flex-col gap-1">
                <p className="text-caption uppercase tracking-wide text-ink-2">Suggested grade</p>
                <p className="flex items-center gap-2 font-serif text-h3">{item.provisional.earned} of {item.provisional.available} <Chip tone="device">On their device</Chip></p>
                {item.provisional.feedback && <p className="text-small text-ink-2">{item.provisional.feedback}</p>}
                <p className="text-small text-ink-2">A provisional mark never counts until you confirm a mark.</p>
              </div>
            ) : (
              <p className="text-small text-ink-2">No provisional mark. This learner's device could not mark written answers, so pick the mark yourself.</p>
            )}
            <div className="flex flex-col gap-2">
              <p className="text-small font-medium">Your mark</p>
              <div role="radiogroup" aria-label="Marks" className="flex flex-wrap gap-1.5">
                {Array.from({ length: item.max + 1 }, (_, i) => String(i)).map((v) => (
                  <button key={v} type="button" role="radio" aria-checked={mark === v} onClick={() => (setMark(v), setError(null))} className={cn("size-10 rounded-full text-small font-medium transition-colors", mark === v ? "bg-ink text-paper" : "border border-line hover:bg-surface-2")}>{v}</button>
                ))}
              </div>
              {error && <p role="alert" className="text-small text-danger">{error}</p>}
            </div>
            <label className="flex flex-col gap-1 text-small font-medium">Feedback to {first(item.learnerUid)} <span className="font-normal text-ink-2">(optional)</span>
              <textarea rows={3} maxLength={1000} value={feedback} onChange={(e) => setFeedback(e.target.value)} className="rounded-control border border-line bg-paper p-3 text-small font-normal" />
            </label>
            <div className="flex justify-end">
              <Button size="sm" onClick={() => void save()} disabled={busy}>Save and next</Button>
            </div>
          </section>
          <ul aria-label="Answers to confirm" className="flex flex-col gap-1 self-start min-[880px]:col-start-1 min-[880px]:row-start-1">
            {queue.map((x) => (
              <li key={x.id}>
                <button type="button" aria-current={x.id === item.id ? "true" : undefined} onClick={() => setCurrent(x.id)} className={cn("w-full rounded-control border p-3 text-left", x.id === item.id ? "border-cloud bg-cloud-soft" : "border-line bg-surface")}>
                  <span className="block text-small font-medium">{nameOf(x.learnerUid)}</span>
                  <span className="block text-caption text-ink-2">Q{x.number} · {x.max} {x.max === 1 ? "mark" : "marks"}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
