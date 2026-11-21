import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { AlertDialog } from "radix-ui";
import { CircleCheck, Flag, PenLine, Wifi, WifiOff } from "lucide-react";
import type { Question } from "@learning-os/schema";
import { getKernel, useRuntime } from "@/ai/runtime";
import { useAuth } from "@/auth/AuthProvider";
import { RunBadge } from "@/components/ai/RunBadge";
import { Markdown } from "@/components/Markdown";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { InkAnswer } from "@/components/study/InkAnswer";
import { Textarea } from "@/components/ui/textarea";
import { announce } from "@/lib/live";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { getServices } from "@/firebase";
import { finishAttempt, lockAttempt, rememberReview, saveAnswer, setFlag, startAttempt, syncAttempt, testQuestions } from "@/exam/attempt";
import { markWrittenOnDevice } from "@/exam/deviceMarking";
import { getExamStore, type Attempt, type StoredTest } from "@/exam/local";
import { resultsReleased, scoreTest, weakestConcept } from "@/exam/scoring";
import { KIND_LABEL, kindOf, marksOf } from "@/exam/select";
import { getMySubmission, sendSubmission } from "@/exam/tests";
import { availability, clock, clockName, endsAt, FIVE_MINUTES, remainingMs } from "@/exam/timing";
import { useTest } from "@/exam/useTest";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { optionLetter } from "@/study/marking";

const plain = (markdown: string) => markdown.replace(/\$/g, "").replace(/\*\*/g, "");
const when = (ms: number) => new Date(ms).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });

/** A confirm dialog (Radix AlertDialog): focus starts on the safe choice, and Escape picks it. */
function Confirm({ open, onOpenChange, title, body, keep, confirm, onConfirm }: { open: boolean; onOpenChange(open: boolean): void; title: string; body: string; keep: string; confirm: string; onConfirm(): void }) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-lg border bg-background p-6 shadow-lg">
          <AlertDialog.Title className="font-display text-title-m font-semibold">{title}</AlertDialog.Title>
          <AlertDialog.Description className="text-body text-muted-foreground">{body}</AlertDialog.Description>
          <div className="flex flex-wrap justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <Button variant="outline" className="pointer-coarse:h-11">{keep}</Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button onClick={onConfirm} className="pointer-coarse:h-11">{confirm}</Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** The bar that replaces the status bar: the test's title, the sync chip, the timer and Exit. Nothing else. */
function TestBar({ title, online, timer, onExit }: { title: string; online: boolean; timer?: { ms: number }; onExit?: () => void }) {
  return (
    <header className="sticky top-0 z-40 flex items-center justify-between gap-3 border-b bg-background px-4 py-2">
      <p className="min-w-0 truncate font-display text-title-s font-semibold">{title}</p>
      <div className="flex shrink-0 items-center gap-3">
        <span className="inline-flex items-center gap-1 text-caption text-muted-foreground" aria-label={online ? "Online" : "Offline. Answers are saved on this device."}>
          {online ? <Wifi aria-hidden className="size-4" /> : <WifiOff aria-hidden className="size-4" />}
          {online ? "Online" : "Offline"}
        </span>
        {timer && (
          <span role="timer" aria-label={clockName(timer.ms)} className="font-display text-title-s font-semibold tabular-nums">
            {clock(timer.ms)}
          </span>
        )}
        {onExit && (
          <Button variant="ghost" size="sm" onClick={onExit} className="pointer-coarse:h-11">
            Exit test
          </Button>
        )}
      </div>
    </header>
  );
}

function Frame({ title, online, timer, onExit, children }: { title: string; online: boolean; timer?: { ms: number }; onExit?: () => void; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-background">
      <a href="#test-main" className="sr-only focus:not-sr-only focus:absolute focus:m-2 focus:rounded focus:bg-background focus:p-2">Skip to content</a>
      <TestBar title={title} online={online} timer={timer} onExit={onExit} />
      <main id="test-main" className="mx-auto w-full max-w-[820px] space-y-6 p-4 min-[600px]:p-6">
        {children}
      </main>
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="space-y-3 rounded-lg border bg-card p-5">{children}</div>;
}

/** The learner's test, from the card before the window to the submitted state and, later, their results (S4.6). */
export function TestTake() {
  const { testId = "" } = useParams();
  const { workspace } = useWorkspace();
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const load = useTest(workspace.id, testId, uid);
  const { online } = useRuntime();
  const title = load.status === "ready" ? load.test.title : "Test";
  useTitle(title);
  const home = `/w/${workspace.id}/today`;

  if (load.status === "loading") {
    return (
      <Frame title="Test" online={online}>
        <div role="status" className="space-y-3">
          <p className="sr-only">Opening the test…</p>
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-40 w-full" />
        </div>
      </Frame>
    );
  }
  if (load.status !== "ready") {
    return (
      <Frame title="Test" online={online}>
        <Card>
          <h1 className="font-display text-title-l font-semibold">{load.status === "missing" ? "This test isn't available" : "This test isn't on this device yet"}</h1>
          <p className="text-body text-muted-foreground">{load.status === "missing" ? "It may have been removed, or it isn't for your batch." : "Connect to the internet to download it."}</p>
          <Button asChild variant="outline"><Link to={home}>Back to Today</Link></Button>
        </Card>
      </Frame>
    );
  }
  return <Run key={`${load.test.id}|${uid}`} test={load.test} questions={testQuestions(load.pack.questions, load.test.questionIds)} language={load.pack.language} uid={uid} online={online} home={home} workspaceId={workspace.id} />;
}

function Run({ test, questions, language, uid, online, home, workspaceId }: { test: StoredTest; questions: Question[]; language: string; uid: string; online: boolean; home: string; workspaceId: string }) {
  const navigate = useNavigate();
  const store = getExamStore();
  const [attempt, setAttempt] = useState<Attempt | null | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());
  const [index, setIndex] = useState(0);
  const [dialog, setDialog] = useState<"submit" | "exit" | null>(null);
  const [marking, setMarking] = useState(false);
  /** The question whose answer is being written by hand, if any. */
  const [inkFor, setInkFor] = useState<string | null>(null);
  const warned = useRef(false);
  const submitting = useRef(false);
  const attemptRef = useRef<Attempt | null>(null);
  attemptRef.current = attempt ?? null;
  const headingRef = useRef<HTMLHeadingElement>(null);

  // The attempt already on this device, if any. Nothing starts until the learner presses Start.
  useEffect(() => {
    let live = true;
    void store.getAttempt(workspaceId, test.id, uid).then((a) => live && setAttempt(a));
    return () => {
      live = false;
    };
  }, [store, workspaceId, test.id, uid]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const send = useCallback(
    async (input: Parameters<typeof sendSubmission>[4]) => {
      const db = getServices()?.db;
      if (!db) throw new Error("offline");
      return sendSubmission(db, workspaceId, test.id, uid, input);
    },
    [workspaceId, test.id, uid],
  );

  const deps = useMemo(() => ({ mark: (answers: Record<string, string>) => markWrittenOnDevice(getKernel(), questions, answers, language), send }), [questions, language, send]);

  // Lock the answers first and show the submitted screen at once; marking and sending then run behind it. A locked attempt
  // that was never marked (the tab closed mid-marking) is finished by the effect below.
  const finish = useCallback(
    async (locked: Attempt) => {
      if (submitting.current) return;
      submitting.current = true;
      setMarking(true);
      try {
        setAttempt(await finishAttempt(store, locked, Date.now(), deps));
        announce("Test submitted.");
      } finally {
        setMarking(false);
        submitting.current = false;
      }
    },
    [store, deps],
  );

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

  // Time up, or a reopened tab after the end: submit with what was saved, no dialog.
  useEffect(() => {
    if (attempt && attempt.submittedAt === null && now >= endsAt(test, attempt.startedAt)) void submit();
  }, [attempt, now, test, submit]);

  // A submitted attempt the server does not have yet is sent again whenever the network is back; the teacher's marks are read when they exist.
  useEffect(() => {
    if (!attempt || attempt.submittedAt === null || attempt.hadLocalModel === null || !online) return;
    let live = true;
    (async () => {
      let current = attempt;
      if (!current.synced) current = await syncAttempt(store, current, send, Date.now());
      const db = getServices()?.db;
      if (current.synced && db) {
        const mine = await getMySubmission(db, workspaceId, test.id, uid).catch(() => null);
        if (mine) current = await rememberReview(store, current, mine, Date.now());
      }
      if (live && current !== attempt) setAttempt(current);
    })();
    return () => {
      live = false;
    };
    // Runs when the attempt is submitted and when the network returns, not on every change of the attempt object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt?.submittedAt, attempt?.hadLocalModel, attempt?.synced, online]);

  const window_ = test;
  const left = attempt && attempt.submittedAt === null ? remainingMs(window_, attempt.startedAt, now) : 0;

  useEffect(() => {
    if (attempt && attempt.submittedAt === null && left > 0 && left <= FIVE_MINUTES && !warned.current && test.durationMinutes * 60_000 > FIVE_MINUTES) {
      warned.current = true;
      announce("5 minutes left. Answers save as you go. The test submits itself at 0:00.");
    }
  }, [attempt, left, test.durationMinutes]);

  if (attempt === undefined) return <Frame title={test.title} online={online}><Skeleton className="h-40 w-full" /></Frame>;

  // ---- before starting
  if (attempt === null) {
    const state = availability(test, now);
    return (
      <Frame title={test.title} online={online}>
        <Card>
          <h1 className="font-display text-title-l font-semibold">{test.title}</h1>
          <p className="text-body text-muted-foreground">
            {state === "before" ? `Opens ${when(test.opensAt)} · ` : state === "closed" ? "This test has closed · " : ""}
            {test.durationMinutes} minutes · {questions.length} questions
          </p>
          <p><span className="rounded-full border px-2 py-0.5 text-caption">Downloaded · works offline</span></p>
          {state === "before" && <p className="text-caption text-muted-foreground">The Start button turns on at {new Date(test.opensAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}.</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={state !== "open"}
              className="pointer-coarse:h-11"
              onClick={async () => {
                const started = await startAttempt(store, test, uid, Date.now());
                setAttempt(started);
              }}
            >
              Start test
            </Button>
            <Button asChild variant="ghost" className="pointer-coarse:h-11"><Link to={home}>Back</Link></Button>
          </div>
        </Card>
      </Frame>
    );
  }

  // ---- submitted
  if (attempt.submittedAt !== null) {
    const score = scoreTest(questions, attempt.answers, attempt.review);
    const released = resultsReleased({ now, closesAt: test.closesAt, showResults: test.showResults }, score);
    if (released) {
      const weakest = weakestConcept(questions, score);
      return (
        <Frame title={test.title} online={online}>
          <Card>
            <h1 ref={headingRef} className="font-display text-title-l font-semibold">Your result</h1>
            <p className="font-display text-display font-semibold tabular-nums" aria-label={`${score.earned} out of ${score.available}`}>
              {score.earned} <span className="text-title-s font-normal text-muted-foreground">out of {score.available}</span>
            </p>
            <p><span className="rounded-full border px-2 py-0.5 text-caption">{Object.keys(attempt.review).length > 0 ? "Reviewed by your teacher" : "Marked exactly"}</span></p>
            {weakest && <p className="text-body">Weakest: {weakest.replace(/-/g, " ")}.</p>}
            <ul className="divide-y rounded-md border" aria-label="Your answers">
              {score.rows.map((row, i) => {
                const entry = attempt.review[row.questionId] as { feedback?: string } | undefined;
                return (
                  <li key={row.questionId} className="space-y-1 p-3">
                    <p className="text-body font-medium">Question {i + 1}: {row.earned} of {row.available}</p>
                    {entry?.feedback && <p className="text-body text-muted-foreground">{entry.feedback}</p>}
                  </li>
                );
              })}
            </ul>
            <Button asChild variant="outline"><Link to={home}>Back to Today</Link></Button>
          </Card>
        </Frame>
      );
    }
    const onDevice = attempt.hadLocalModel === true;
    const written = questions.some((q) => kindOf(q) === "written");
    const body = !written
      ? attempt.synced ? "Your answers are sent to your teacher. They are marked now." : "Your answers are saved on this device. Your teacher gets everything when you're back online."
      : attempt.synced
        ? onDevice ? "Your answers are sent to your teacher. Multiple-choice answers are marked now. Written answers get a provisional mark here, and your teacher confirms them." : "Your answers are sent to your teacher. Multiple-choice answers are marked now. Your teacher marks the written ones."
        : onDevice ? "Your answers are saved on this device. Multiple-choice answers are marked now. Written answers get a provisional mark here, and your teacher confirms them. Your teacher gets everything when you're back online." : "Your answers are saved on this device. Multiple-choice answers are marked now. Your teacher marks the written ones. Your teacher gets everything when you're back online.";
    return (
      <Frame title={test.title} online={online}>
        <Card>
          <h1 ref={headingRef} className="flex items-center gap-2 font-display text-title-l font-semibold">
            <CircleCheck aria-hidden className="size-6 text-success" />
            Submitted
          </h1>
          {marking ? <p role="status" className="text-body text-muted-foreground">Checking against the rubric on this device…</p> : <p className="text-body">{body}</p>}
          {onDevice && written && !marking && <RunBadge target="device" />}
          <p className="text-caption text-muted-foreground">
            {test.showResults ? `You'll see your result after the test closes on ${when(test.closesAt)} and your teacher has confirmed the written marks.` : "Your teacher will share results with you."}
          </p>
          <Button asChild variant="outline" className="pointer-coarse:h-11"><Link to={home}>Back to Today</Link></Button>
        </Card>
      </Frame>
    );
  }

  // ---- answering
  const q = questions[Math.min(index, questions.length - 1)]!;
  const answered = (id: string) => (attempt.answers[id] ?? "").trim() !== "";
  const flagged = attempt.flags.includes(q.id);
  const answeredCount = questions.filter((x) => answered(x.id)).length;
  const flaggedCount = attempt.flags.length;
  const last = index >= questions.length - 1;
  const setAnswer = async (value: string) => {
    const cur = attemptRef.current!;
    const next = await saveAnswer(store, test, cur, q.id, value, Date.now());
    attemptRef.current = next;
    setAttempt(next);
  };
  const go = (to: number) => {
    setIndex(Math.max(0, Math.min(questions.length - 1, to)));
    setTimeout(() => headingRef.current?.focus(), 0);
  };
  const stemId = `stem-${q.id}`;
  const value = attempt.answers[q.id] ?? "";

  return (
    <Frame title={test.title} online={online} timer={{ ms: left }} onExit={() => setDialog("exit")}>
      {left > 0 && left <= FIVE_MINUTES && test.durationMinutes * 60_000 > FIVE_MINUTES && (
        <Alert variant="warning" role="status">
          <AlertTitle>5 minutes left</AlertTitle>
          <AlertDescription className="text-foreground">Answers save as you go. The test submits itself at 0:00.</AlertDescription>
        </Alert>
      )}
      <header className="space-y-1">
        <p className="text-caption uppercase tracking-wide text-muted-foreground">{test.title}</p>
        <h1 ref={headingRef} tabIndex={-1} className="font-display text-title-l font-semibold outline-none max-[600px]:text-title-s">Question {index + 1} of {questions.length}</h1>
      </header>

      <nav aria-label="Questions">
        <ol className="flex flex-wrap gap-2">
          {questions.map((x, i) => {
            const done = answered(x.id);
            const flag = attempt.flags.includes(x.id);
            return (
              <li key={x.id}>
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-current={i === index ? "step" : undefined}
                  aria-label={`Question ${i + 1}${done ? ", answered" : ""}${flag ? ", flagged" : ""}`}
                  className={cn(
                    "relative grid size-11 place-items-center rounded-md border text-body font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring forced-colors:border-[CanvasText]",
                    done && "bg-primary-soft",
                    i === index && "border-2 border-primary",
                  )}
                >
                  {flag ? <Flag aria-hidden className="size-4" /> : i + 1}
                  {done && <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-primary forced-colors:bg-[CanvasText]" />}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <section className="space-y-4 rounded-lg border bg-card p-5" aria-labelledby={stemId}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-caption uppercase tracking-wide text-muted-foreground">
            Question {index + 1} · {KIND_LABEL[kindOf(q)].toLowerCase()} · {marksOf(q)} {marksOf(q) === 1 ? "mark" : "marks"}
          </p>
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={flagged}
            onClick={async () => {
              const next = await setFlag(store, test, attemptRef.current!, q.id, !flagged, Date.now());
              attemptRef.current = next;
              setAttempt(next);
            }}
            className="pointer-coarse:h-11"
          >
            <Flag aria-hidden />
            Flag for review
          </Button>
        </div>
        <div id={stemId} className="font-serif text-reader">
          <Markdown>{q.stem}</Markdown>
        </div>

        {q.type === "mcq" && (
          <RadioGroup aria-labelledby={stemId} value={value} onValueChange={(v) => void setAnswer(v)} className="gap-2">
            {q.options!.map((option, i) => (
              <label key={option} className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-md border p-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", option === value && "border-primary bg-primary-soft")}>
                <RadioGroupItem value={option} aria-label={`${optionLetter(i)}. ${plain(option)}`} />
                <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-sm border text-caption font-medium">{optionLetter(i)}</span>
                <span className="min-w-0 flex-1"><Markdown inline>{option}</Markdown></span>
              </label>
            ))}
          </RadioGroup>
        )}
        {q.type === "numeric" && (
          <div className="space-y-2">
            <label htmlFor={`answer-${q.id}`} className="text-body font-medium">Your answer</label>
            <Input id={`answer-${q.id}`} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => void setAnswer(e.target.value)} className="max-w-xs pointer-coarse:h-11" />
          </div>
        )}
        {(q.type === "short" || q.type === "long") && inkFor === q.id && (
          <InkAnswer
            storageKey={`learningOs.ink.v1.test.${test.id}.${q.id}`}
            onTypeInstead={() => setInkFor(null)}
            onConfirmed={(answer) => {
              // The confirmed lines are the saved answer (text, so marking and the teacher see what the learner confirmed).
              void setAnswer(answer);
              setInkFor(null);
            }}
          />
        )}
        {(q.type === "short" || q.type === "long") && inkFor !== q.id && (
          <div className="space-y-2">
            <label htmlFor={`answer-${q.id}`} className="text-body font-medium">Your answer</label>
            <Textarea id={`answer-${q.id}`} rows={q.type === "long" ? 8 : 4} value={value} onChange={(e) => void setAnswer(e.target.value)} />
            <Button type="button" size="sm" variant="ghost" onClick={() => setInkFor(q.id)} className="pointer-coarse:h-11">
              <PenLine aria-hidden />
              Write by hand
            </Button>
          </div>
        )}
        <p className="text-caption text-muted-foreground">Saved on this device</p>
      </section>

      <div className="flex justify-between gap-2">
        <Button variant="ghost" disabled={index === 0} onClick={() => go(index - 1)} className="pointer-coarse:h-11">Previous</Button>
        {last ? (
          <Button onClick={() => setDialog("submit")} className="pointer-coarse:h-11">Submit test…</Button>
        ) : (
          <Button onClick={() => go(index + 1)} className="pointer-coarse:h-11">Next</Button>
        )}
      </div>

      <Confirm
        open={dialog === "submit"}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Submit your test?"
        body={`You answered ${answeredCount} of ${questions.length}.${flaggedCount > 0 ? ` ${flaggedCount === 1 ? "1 question is" : `${flaggedCount} questions are`} flagged.` : ""} You can't change answers after submitting.`}
        keep="Keep working"
        confirm="Submit test"
        onConfirm={() => void submit()}
      />
      <Confirm
        open={dialog === "exit"}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Exit the test?"
        body="Your answers so far are saved on this device. The timer keeps running while you're away, and the test submits itself at 0:00."
        keep="Keep working"
        confirm="Exit test"
        onConfirm={() => navigate(home)}
      />
    </Frame>
  );
}

