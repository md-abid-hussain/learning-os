import { CircleCheck, Laptop } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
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
  useTitle("Marks to confirm", "Classroom", classId ? `/classroom?c=${classId}` : "/classroom");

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
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-h1">Marks to confirm</h1>
        <p className="text-small text-ink-2">Written answers, with the mark the learner's device suggested when it could. Confirm each before results go out. Multiple choice and numeric answers are marked already.</p>
      </header>
      {loading && <div className="h-40 animate-pulse rounded-[12px] bg-surface-2" aria-hidden />}
      {loaded.status !== "loading" && loaded.status !== "ready" && <p className="text-small text-ink-2">The test or its unit is not on this device. Connect to the internet and open this page again.</p>}
      {subs.load.status === "error" && (
        <p className="text-small text-ink-2">The answers could not be read. {groupMessage({ code: subs.load.code })} <button type="button" className="underline" onClick={subs.reload}>Try again</button></p>
      )}
      {queue && queue.length === 0 && (
        <div className="flex flex-col items-start gap-2 rounded-[12px] border border-line p-5">
          <CircleCheck aria-hidden className="size-6 text-success" />
          <p className="font-medium">{initial && initial.length > 0 ? "All marks confirmed" : "Nothing to confirm"}</p>
          <p className="text-small text-ink-2">{initial && initial.length > 0 ? "Learners see their results when the test window closes." : "No written answers are waiting for a mark."}</p>
        </div>
      )}
      {queue && item && (
        <div className="flex flex-wrap items-start gap-6">
          <nav aria-labelledby="queue-h" className="flex min-w-0 flex-[1_1_220px] flex-col gap-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="queue-h" className="text-h3">To confirm</h2>
              <span className="text-caption text-ink-2">{queue.length} left</span>
            </div>
            <ul aria-label="Answers to confirm" className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
              {queue.map((x) => (
                <li key={x.id}>
                  <button type="button" aria-current={x.id === item.id ? "true" : undefined} onClick={() => setCurrent(x.id)} className={cn("flex min-h-[52px] w-full flex-col justify-center gap-px px-3.5 py-2 text-left hover:bg-surface-2", x.id === item.id && "bg-surface-2")}>
                    <span className="max-w-full truncate text-body font-medium">{nameOf(x.learnerUid)}</span>
                    <span className="text-caption text-ink-2">Q{x.number}, {x.max} {x.max === 1 ? "mark" : "marks"}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <section className="min-w-0 flex-[999_1_500px] divide-y divide-line overflow-hidden rounded-[12px] border border-line" aria-labelledby="review-h">
            <h2 id="review-h" ref={headingRef} tabIndex={-1} className="sr-only outline-none">{nameOf(item.learnerUid)}, question {item.number}</h2>
            <div className="flex flex-col gap-3 px-[18px] py-4">
              <p className="text-small font-medium text-ink-2">Q{item.number}, {item.max} {item.max === 1 ? "mark" : "marks"}</p>
              <Markdown>{item.question.stem}</Markdown>
              <div className="flex flex-col gap-1 rounded-[8px] bg-surface-2 px-3 py-2.5">
                <p className="text-caption font-medium text-ink-2">{first(item.learnerUid)}'s answer</p>
                <p className="whitespace-pre-wrap break-words text-small leading-5">{item.answer}</p>
              </div>
            </div>
            <details className="group" open>
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-[18px] text-small font-medium [&::-webkit-details-marker]:hidden">
                Reference answer and rubric
                <SummaryChevron />
              </summary>
              <div className="flex flex-col gap-2.5 px-[18px] pb-4">
                <Markdown>{item.question.answer}</Markdown>
                <ul className="list-disc pl-5 text-small">
                  {item.question.rubric?.criteria.map((c) => (
                    <li key={c.id} className="mt-1">
                      {c.description} <span className="text-ink-2">({c.marks})</span>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
            <div className="flex flex-col gap-1.5 px-[18px] py-4">
              {item.provisional ? (
                <>
                  <p className="text-small font-medium text-ink-2">Suggested mark</p>
                  <p className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
                    <span className="text-h2 tabular-nums">{item.provisional.earned} of {item.provisional.available}</span>
                    <Chip tone="device"><Laptop aria-hidden className="size-3.5" />On their device</Chip>
                  </p>
                  {item.provisional.feedback && <p className="text-small leading-5">{item.provisional.feedback}</p>}
                  <p className="text-caption text-ink-2">A provisional mark never counts until you confirm one.</p>
                </>
              ) : (
                <p className="text-small text-ink-2">No provisional mark. This learner's device could not mark written answers, so pick the mark yourself.</p>
              )}
            </div>
            <div className="flex flex-col gap-3.5 px-[18px] py-4">
              <div className="flex flex-col gap-2">
                <p id="mark-l" className="text-small font-medium">Your mark</p>
                <div role="radiogroup" aria-labelledby="mark-l" className="flex flex-wrap gap-1.5">
                  {Array.from({ length: item.max + 1 }, (_, i) => String(i)).map((v) => (
                    <button key={v} type="button" role="radio" aria-checked={mark === v} onClick={() => (setMark(v), setError(null))} className={cn("h-8 w-9 rounded-[8px] border text-small font-medium tabular-nums", mark === v ? "border-ink bg-ink text-surface" : "border-line bg-surface hover:bg-surface-2")}>{v}</button>
                  ))}
                </div>
                {error && <p role="alert" className="text-small text-danger">{error}</p>}
              </div>
              <label className="flex flex-col gap-1.5 text-small font-medium">
                <span>Feedback to {first(item.learnerUid)} <span className="font-normal text-ink-2">(optional)</span></span>
                <textarea rows={3} maxLength={1000} value={feedback} onChange={(e) => setFeedback(e.target.value)} className="block w-full resize-y rounded-[10px] border border-line bg-surface px-3 py-2.5 text-small font-normal leading-5" />
              </label>
              <div className="flex justify-end">
                <Button onClick={() => void save()} disabled={busy}>Save and next</Button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
