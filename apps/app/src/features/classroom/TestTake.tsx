import { AlertDialog } from "radix-ui";
import { Check, ChevronLeft, ChevronRight, CircleCheck, Flag, Keyboard, PenLine, Wifi, WifiOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import type { Question } from "@learning-os/schema";
import { useAuth } from "@/auth/AuthProvider";
import { getServices } from "@/auth/firebase";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { optionLetter } from "@/features/study/lib/marking";
import { parseDrawing } from "@/features/study/lib/ink";
import { storage } from "@/kernel/storage";
import { InkAnswer } from "@/features/study/ui/InkAnswer";
import { getKernel, useRuntime } from "@/kernel/runtime";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { ANSWER_MAX, finishAttempt, lockAttempt, rememberReview, saveAnswer, setFlag, startAttempt, syncAttempt, testQuestions } from "./exam/attempt";
import { markWrittenOnDevice } from "./exam/deviceMarking";
import { getExamStore, type Attempt, type StoredTest } from "./exam/local";
import { resultsReleased, scoreTest, submittedNote, weakestConcept } from "./exam/scoring";
import { KIND_LABEL, kindOf, marksOf } from "./exam/select";
import { getMySubmission, sendSubmission } from "./exam/tests";
import { availability, clock, clockName, endsAt, FIVE_MINUTES, remainingMs } from "./exam/timing";
import { useTest } from "./exam/useTest";
import { displayLocale } from "@/lib/locale";

const when = (ms: number) => new Date(ms).toLocaleString(displayLocale(), { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });

/**
 * A written answer: typed, or handwritten and read back as text. Handwriting goes through the same reader as Practice (on this
 * device when its model is ready); the learner fixes what it read and confirms, and only that text is kept and marked, so
 * marking is unchanged and never sees the picture.
 */
export function WrittenAnswer({ inkKey, rows, value, onChange, className }: { inkKey: string; rows: number; value: string; onChange: (v: string) => void; className: string }) {
  // Strokes left on the page (not yet read and confirmed) reopen in Write, so leaving a question never hides handwriting that does not count yet.
  const [mode, setMode] = useState<"type" | "ink">(() => ((parseDrawing(storage.get(inkKey))?.strokes.length ?? 0) > 0 ? "ink" : "type"));
  return (
    <div className="flex flex-col gap-2">
      <div
        role="radiogroup"
        aria-label="How to answer"
        className="flex gap-1.5"
        onKeyDown={(e) => {
          // One stop in the group, arrow keys move between the two choices (the radio pattern).
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          const next = mode === "type" ? "ink" : "type";
          setMode(next);
          (e.currentTarget.querySelector(`[data-choice="${next}"]`) as HTMLElement | null)?.focus();
        }}
      >
        {([["type", "Type", Keyboard], ["ink", "Write", PenLine]] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="radio"
            data-choice={id}
            aria-checked={mode === id}
            tabIndex={mode === id ? 0 : -1}
            onClick={() => setMode(id)}
            className={cn("inline-flex h-7 items-center gap-1.5 rounded-[7px] border px-2.5 text-small font-medium transition-colors", mode === id ? "border-ink bg-surface-2 text-ink" : "border-line text-ink-2 hover:bg-surface-2 hover:text-ink")}
          >
            <Icon aria-hidden="true" className="size-3.5" /> {label}
          </button>
        ))}
      </div>
      {mode === "ink" ? (
        <InkAnswer
          storageKey={inkKey}
          onTypeInstead={() => setMode("type")}
          onConfirmed={(answer) => {
            // Handwriting adds to what is already typed instead of replacing it.
            onChange(value.trim() ? `${value.trimEnd()}
${answer}` : answer);
            setMode("type");
          }}
        />
      ) : (
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-small font-medium">
            Your answer
            <textarea rows={rows} value={value} maxLength={ANSWER_MAX} onChange={(e) => onChange(e.target.value)} className={className} />
          </label>
          {value.length >= ANSWER_MAX * 0.9 && (
            <span role="status" className="text-caption text-ink-2">
              {value.length >= ANSWER_MAX ? "That is the longest answer that can be kept." : `${ANSWER_MAX - value.length} characters left.`}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function Confirm({ open, onOpenChange, title, body, keep, confirm, onConfirm }: { open: boolean; onOpenChange(open: boolean): void; title: string; body: string; keep: string; confirm: string; onConfirm(): void }) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-ink/40" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-[12px] border border-line bg-paper p-6">
          <AlertDialog.Title className="text-h3">{title}</AlertDialog.Title>
          <AlertDialog.Description className="text-small text-ink-2">{body}</AlertDialog.Description>
          <div className="flex flex-wrap justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <Button variant="outline" size="sm">{keep}</Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button size="sm" onClick={onConfirm}>{confirm}</Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3 rounded-[12px] border border-line bg-surface p-5">{children}</div>;
}

/** Where one written answer's handwriting is kept on this device while the test is open. */
export const inkKeyOf = (attemptKey: string, questionId: string) => `learningOs.ink.v1.test.${attemptKey}.${questionId}`;

/** The learner's test, from the card before the window to the submitted state and, later, their result. */
export function Component() {
  const { testId = "" } = useParams();
  const [params] = useSearchParams();
  const classId = params.get("c") ?? "";
  const { user, status: authStatus } = useAuth();
  const uid = user?.uid ?? "";
  const load = useTest(classId, testId, uid, authStatus === "ready");
  const { online } = useRuntime();
  useTitle(load.status === "ready" ? load.test.title : "Test");
  const home = `/classroom?c=${classId}`;

  if (load.status === "loading") return <div role="status" className="h-40 animate-pulse rounded-[12px] bg-surface-2"><span className="sr-only">Opening the test</span></div>;
  if (load.status !== "ready") {
    return (
      <Card>
        <h1 className="text-h1">{load.status === "missing" ? "This test isn't available" : "This test isn't on this device yet"}</h1>
        <p className="text-small text-ink-2">{load.status === "missing" ? "It may have been removed, or it isn't for you." : "Connect to the internet to download it."}</p>
        <div><Button asChild variant="outline" size="sm"><Link to={home}>Back to the class</Link></Button></div>
      </Card>
    );
  }
  return <Run key={`${load.test.id}|${uid}`} test={load.test} questions={testQuestions(load.pack.questions, load.test.questionIds)} language={load.pack.language} uid={uid} online={online} home={home} classId={classId} />;
}

function Run({ test, questions, language, uid, online, home, classId }: { test: StoredTest; questions: Question[]; language: string; uid: string; online: boolean; home: string; classId: string }) {
  const navigate = useNavigate();
  const store = getExamStore();
  const [attempt, setAttempt] = useState<Attempt | null | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());
  const [index, setIndex] = useState(0);
  const [dialog, setDialog] = useState<"submit" | "exit" | null>(null);
  const [marking, setMarking] = useState(false);
  const submitting = useRef(false);
  // Coming back to the tab asks again for the teacher's marks (a result is released while the learner is away).
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && setFocusTick((n) => n + 1);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  const attemptRef = useRef<Attempt | null>(null);
  attemptRef.current = attempt ?? null;
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    void store.getAttempt(classId, test.id, uid).then((a) => live && setAttempt(a));
    return () => {
      live = false;
    };
  }, [store, classId, test.id, uid]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const send = useCallback(
    async (input: Parameters<typeof sendSubmission>[4]) => {
      const db = getServices()?.db;
      if (!db) throw new Error("offline");
      return sendSubmission(db, classId, test.id, uid, input);
    },
    [classId, test.id, uid],
  );
  const deps = useMemo(() => ({ mark: (answers: Record<string, string>) => markWrittenOnDevice(getKernel(), questions, answers, language), send }), [questions, language, send]);

  // Lock the answers first and show the submitted screen at once; marking and sending run behind it.
  const finish = useCallback(
    async (locked: Attempt) => {
      if (submitting.current) return;
      submitting.current = true;
      setMarking(true);
      try {
        setAttempt(await finishAttempt(store, locked, Date.now(), deps));
      } finally {
        setMarking(false);
        submitting.current = false;
      }
    },
    [store, deps],
  );
  // Handwriting is kept on the device only while the test is open. Once it is submitted the strokes are of no use (the confirmed
  // text was what was sent), and they would otherwise stay in this browser for the next person to find.
  const submittedAt = attempt?.submittedAt ?? null;
  const attemptKey = attempt?.key;
  useEffect(() => {
    if (submittedAt === null || !attemptKey) return;
    for (const q of questions) storage.remove(inkKeyOf(attemptKey, q.id));
  }, [submittedAt, attemptKey, questions]);

  const submit = useCallback(async () => {
    const current = attemptRef.current;
    if (!current || submitting.current) return;
    setDialog(null);
    const locked = await lockAttempt(store, test, current, Date.now());
    attemptRef.current = locked;
    setAttempt(locked);
    await finish(locked);
  }, [store, test, finish]);

  useEffect(() => {
    if (attempt && attempt.submittedAt !== null && attempt.hadLocalModel === null && !submitting.current) void finish(attempt);
  }, [attempt, finish]);
  // Time up, or a tab reopened after the end: submit what was saved.
  useEffect(() => {
    if (attempt && attempt.submittedAt === null && now >= endsAt(test, attempt.startedAt)) void submit();
  }, [attempt, now, test, submit]);
  // A submitted attempt the server does not have yet is sent again when the network is back; the teacher's marks are read when they exist.
  useEffect(() => {
    if (!attempt || attempt.submittedAt === null || attempt.hadLocalModel === null || !online) return;
    let live = true;
    (async () => {
      let current = attempt;
      if (!current.synced) current = await syncAttempt(store, current, send, Date.now());
      const db = getServices()?.db;
      if (current.synced && db) {
        const mine = await getMySubmission(db, classId, test.id, uid).catch(() => null);
        if (mine) current = await rememberReview(store, current, mine, Date.now());
      }
      if (live && current !== attempt) setAttempt(current);
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt?.submittedAt, attempt?.hadLocalModel, attempt?.synced, online, focusTick]);

  const left = attempt && attempt.submittedAt === null ? remainingMs(test, attempt.startedAt, now) : 0;

  if (attempt === undefined) return <div className="h-40 animate-pulse rounded-[12px] bg-surface-2" aria-hidden />;

  if (attempt === null) {
    const state = availability(test, now);
    return (
      <Card>
        <h1 className="text-h1">{test.title}</h1>
        <p className="text-small text-ink-2">
          {state === "before" ? `Opens ${when(test.opensAt)}, ` : state === "closed" ? "This test has closed, " : ""}
          {test.durationMinutes} minutes, {questions.length} questions
        </p>
        <div><Chip tone="device">Downloaded, works offline</Chip></div>
        <div className="flex gap-2">
          <Button size="sm" disabled={state !== "open"} onClick={async () => setAttempt(await startAttempt(store, test, uid, Date.now()))}>Start test</Button>
          <Button asChild size="sm" variant="ghost"><Link to={home}>Back</Link></Button>
        </div>
      </Card>
    );
  }

  if (attempt.submittedAt !== null) {
    const score = scoreTest(questions, attempt.answers, attempt.review);
    const released = resultsReleased({ now, closesAt: test.closesAt, showResults: test.showResults }, score);
    if (released) {
      const weakest = weakestConcept(questions, score);
      return (
        <Card>
          <h1 className="text-h1">Your result</h1>
          <p className="text-h1 tabular-nums" aria-label={`${score.earned} out of ${score.available}`}>{score.earned} <span className="text-body text-ink-2">out of {score.available}</span></p>
          <div><Chip tone="outline">{Object.keys(attempt.review).length > 0 ? "Reviewed by your teacher" : "Marked exactly"}</Chip></div>
          {weakest && <p className="text-small">Weakest: {weakest.replace(/-/g, " ")}.</p>}
          <ul className="divide-y divide-line rounded-control border border-line" aria-label="Your answers">
            {score.rows.map((row, i) => {
              const entry = attempt.review[row.questionId] as { feedback?: string } | undefined;
              return (
                <li key={row.questionId} className="p-3">
                  <p className="text-small font-medium">Question {i + 1}: {row.earned} of {row.available}</p>
                  {entry?.feedback && <p className="text-small text-ink-2">{entry.feedback}</p>}
                </li>
              );
            })}
          </ul>
          <div><Button asChild size="sm" variant="outline"><Link to={home}>Back to the class</Link></Button></div>
        </Card>
      );
    }
    const onDevice = attempt.hadLocalModel === true;
    const written = questions.some((q) => kindOf(q) === "written");
    const sent = attempt.synced ? "Your answers are sent to your teacher." : "Your answers are saved on this device. Your teacher gets everything when you are back online.";
    const how = !written ? "They are marked now." : onDevice ? "Multiple-choice answers are marked now. Written ones get a provisional mark here, which your teacher confirms." : "Multiple-choice answers are marked now. Your teacher marks the written ones.";
    return (
      <Card>
        <h1 className="flex items-center gap-2 text-h1"><CircleCheck aria-hidden className="size-5 text-success" /> Submitted</h1>
        {marking ? <p role="status" className="text-small text-ink-2">Checking against the rubric on this device</p> : <p className="text-small">{sent} {how}</p>}
        {onDevice && written && !marking && <div><Chip tone="device">Marked on this device</Chip></div>}
        <p className="text-caption text-ink-2">{submittedNote({ now, closesAt: test.closesAt, showResults: test.showResults }, score, when(test.closesAt))}</p>
        <div><Button asChild size="sm" variant="outline"><Link to={home}>Back to the class</Link></Button></div>
      </Card>
    );
  }

  const q = questions[Math.min(index, questions.length - 1)]!;
  const answered = (id: string) => (attempt.answers[id] ?? "").trim() !== "";
  const flagged = attempt.flags.includes(q.id);
  const answeredCount = questions.filter((x) => answered(x.id)).length;
  const last = index >= questions.length - 1;
  const value = attempt.answers[q.id] ?? "";
  const setAnswer = async (v: string) => {
    const next = await saveAnswer(store, test, attemptRef.current!, q.id, v, Date.now());
    attemptRef.current = next;
    setAttempt(next);
  };
  const go = (to: number) => {
    setIndex(Math.max(0, Math.min(questions.length - 1, to)));
    setTimeout(() => headingRef.current?.focus(), 0);
  };
  const field = "w-full rounded-control border border-line bg-surface p-3 text-small text-ink";

  return (
    <div className="mx-auto flex w-full max-w-[820px] flex-col gap-5">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-[1_1_200px] truncate text-h3">{test.title}</p>
        <div className="flex shrink-0 items-center gap-3.5">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-caption text-ink-2" aria-label={online ? "Online" : "Offline. Answers are saved on this device."}>
            {online ? <Wifi aria-hidden className="size-4" /> : <WifiOff aria-hidden className="size-4" />}
            {online ? "Online" : "Offline"}
          </span>
          <span className="inline-flex items-baseline gap-[5px] whitespace-nowrap"><span role="timer" aria-label={clockName(left)} className="text-[15px] font-semibold leading-5 tabular-nums">{clock(left)}</span><span aria-hidden="true" className="text-caption text-ink-2">left</span></span>
          <Button variant="outline" onClick={() => setDialog("exit")}>Exit test</Button>
        </div>
      </header>
      {left > 0 && left <= FIVE_MINUTES && test.durationMinutes * 60_000 > FIVE_MINUTES && <p role="status" className="rounded-[8px] bg-warn-soft px-3 py-2 text-small text-ink">5 minutes left. Answers save as you go. The test submits itself at 0:00.</p>}
      <div className="flex flex-col gap-3">
      <h1 ref={headingRef} tabIndex={-1} className="outline-none text-h1">Question {index + 1} of {questions.length}</h1>
      <nav aria-label="Questions">
        <ol className="flex flex-wrap gap-1.5">
          {questions.map((x, i) => (
            <li key={x.id} className="shrink-0">
              <button
                type="button"
                onClick={() => go(i)}
                aria-current={i === index ? "step" : undefined}
                aria-label={`Question ${i + 1}${answered(x.id) ? ", answered" : ""}${attempt.flags.includes(x.id) ? ", flagged" : ""}`}
                className={cn("grid size-8 place-items-center rounded-[8px] text-small font-medium tabular-nums", answered(x.id) ? "bg-surface-2 text-ink" : "bg-surface text-ink-2", i === index ? "border-2 border-ink" : "border border-line")}
              >
                {attempt.flags.includes(x.id) ? <Flag aria-hidden className="size-4" /> : i + 1}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      </div>
      <section className="flex flex-col gap-4 rounded-[12px] border border-line bg-surface px-5 pb-4 pt-[18px]" aria-labelledby="stem">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-small font-medium text-ink-2">{KIND_LABEL[kindOf(q)]}, {marksOf(q)} {marksOf(q) === 1 ? "mark" : "marks"}</p>
          <Button variant="ghost" size="sm" aria-pressed={flagged} className={flagged ? "text-ink" : undefined} onClick={async () => {
            const next = await setFlag(store, test, attemptRef.current!, q.id, !flagged, Date.now());
            attemptRef.current = next;
            setAttempt(next);
          }}>
            <Flag aria-hidden /> Flag for review
          </Button>
        </div>
        <div id="stem" className="text-body"><Markdown>{q.stem}</Markdown></div>
        {q.type === "mcq" && (
          <div role="radiogroup" aria-labelledby="stem" className="flex flex-col gap-2">
            {q.options!.map((option, i) => (
              <label key={option} className={cn("relative flex min-h-11 cursor-pointer items-center gap-3 rounded-[8px] border px-3 py-[9px] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink", option === value ? "border-ink bg-surface-2" : "border-line bg-surface hover:bg-surface-2")}>
                <input type="radio" name={`q-${q.id}`} checked={option === value} onChange={() => void setAnswer(option)} aria-label={`${optionLetter(i)}. ${option.replace(/[$*]/g, "")}`} className="absolute size-px opacity-0" />
                <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-[6px] border text-caption font-semibold", option === value ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink-2")}>{optionLetter(i)}</span>
                <span className="min-w-0 flex-1 text-[14px] leading-5"><Markdown inline>{option}</Markdown></span>
              </label>
            ))}
          </div>
        )}
        {q.type === "numeric" && (
          <label className="flex flex-col gap-1 text-small font-medium">Your answer
            <input inputMode="decimal" autoComplete="off" value={value} onChange={(e) => void setAnswer(e.target.value)} className={cn(field, "max-w-xs")} />
          </label>
        )}
        {(q.type === "short" || q.type === "long") && (
          <WrittenAnswer key={q.id} inkKey={inkKeyOf(attempt.key, q.id)} rows={q.type === "long" ? 8 : 4} value={value} onChange={(v) => void setAnswer(v)} className={field} />
        )}
        <p className="inline-flex items-center gap-1.5 text-caption text-ink-2"><Check aria-hidden className="size-3.5" />Saved on this device</p>
      </section>
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="ghost" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft aria-hidden />Previous</Button>
        {last ? <Button onClick={() => setDialog("submit")}>Submit test</Button> : <Button onClick={() => go(index + 1)}>Next<ChevronRight aria-hidden /></Button>}
      </div>
      <Confirm open={dialog === "submit"} onOpenChange={(o) => !o && setDialog(null)} title="Submit your test?" body={`You answered ${answeredCount} of ${questions.length}.${attempt.flags.length > 0 ? ` ${attempt.flags.length} flagged.` : ""} You cannot change answers after submitting.`} keep="Keep working" confirm="Submit test" onConfirm={() => void submit()} />
      <Confirm open={dialog === "exit"} onOpenChange={(o) => !o && setDialog(null)} title="Exit the test?" body="Your answers so far are saved on this device. The timer keeps running while you are away, and the test submits itself at 0:00." keep="Keep working" confirm="Exit test" onConfirm={() => navigate(home)} />
    </div>
  );
}
