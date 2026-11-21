import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, CircleCheck, CircleX, Layers, Lightbulb, PenLine } from "lucide-react";
import type { Question } from "@learning-os/schema";
import { getKernel, useRuntime } from "@/ai/runtime";
import { isEnglish } from "@/ai/tutorTasks";
import { usePlannedRun } from "@/ai/usePlannedRun";
import { RunBadge, RunHint } from "@/components/ai/RunBadge";
import { REASON_SHORT } from "@/components/ai/labels";
import { Markdown } from "@/components/Markdown";
import { DictationMic } from "@/components/study/DictationMic";
import { InkAnswer } from "@/components/study/InkAnswer";
import { HintPanel } from "@/components/study/HintPanel";
import { PackBar } from "@/components/study/PackNav";
import { RubricResult } from "@/components/study/RubricResult";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { announce } from "@/lib/live";
import { useViewport } from "@/lib/platform";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { vocabularyOf } from "@/study/dictation";
import { gradeTask, hintTask, tidyHint } from "@/study/grading";
import { chooseHint } from "@/study/hintLeak";
import { markMcq, markNumeric, optionLetter } from "@/study/marking";
import { buildSet } from "@/study/practiceSet";
import { cardsPath } from "@/study/paths";
import { useGrader } from "@/study/useGrader";
import { passagesForQuestion } from "@/study/passages";
import { wrongChecks } from "@learning-os/kernel";
import { Page } from "../Page";
import { usePack } from "./PackLayout";

const plain = (markdown: string) => markdown.replace(/\$/g, "").replace(/\*\*/g, "");

interface Done {
  questionId: string;
  outcome: "correct" | "partial" | "incorrect" | "none";
  /** Right on the first try with no hint. */
  firstTime: boolean;
}

/**
 * Practice (S3.5, S3.6): one question at a time from the pack. Multiple choice and numeric answers are marked in code, at
 * once, with no AI. Written answers are graded against the pack's rubric through the Kernel, on this device when its model
 * is ready, and every grade shows where it ran. Pack hints come one at a time; a hint the device writes for a wrong numeric
 * answer is checked against the answer key before it is shown. Every action is a local study event.
 */
export function Practice() {
  const { setId } = useParams();
  const { pack, state, base } = usePack();
  const [round, setRound] = useState(0);
  // The set is picked when a session opens and kept for the session; "Practise again" opens a new one.
  const set = useMemo(() => buildSet(pack, state, setId), [setId, round, pack]); // eslint-disable-line react-hooks/exhaustive-deps
  useTitle(`Practice · ${pack.title}`);
  if (!set || set.questions.length === 0) return <NothingToPractise base={base} />;
  return <Session key={`${setId ?? "all"}:${round}`} title={set.title} questions={set.questions} onAgain={() => setRound((n) => n + 1)} />;
}

function Session({ title, questions, onAgain }: { title: string; questions: Question[]; onAgain(): void }) {
  const { pack, base } = usePack();
  const phone = useViewport() === "phone";
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState<Done[]>([]);
  const finished = done.length === questions.length;
  const question = questions[index];

  const advance = useCallback(
    (result: Done) => {
      setDone((now) => [...now, result]);
      setIndex((now) => now + 1);
    },
    [],
  );

  const concept = question ? pack.concepts.find((c) => c.id === question.conceptIds[0]) : undefined;
  const rightFirst = done.filter((d) => d.firstTime).length;

  return (
    <Page width="reader">
      {phone ? (
        <Link to={base} className="inline-flex min-h-11 items-center gap-1.5 text-body text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          <ArrowLeft aria-hidden className="size-4" />
          {pack.title}
        </Link>
      ) : (
        <PackBar />
      )}

      <header className="flex flex-wrap items-end justify-between gap-2">
        <h1 tabIndex={-1} className="font-display text-title-l font-semibold outline-none">
          Practice: {title}
        </h1>
        <p className="text-body tabular-nums text-muted-foreground">{finished ? `${questions.length} of ${questions.length}` : `${index + 1} of ${questions.length}`}</p>
      </header>
      <Progress value={(done.length / questions.length) * 100} aria-label="Questions answered" />

      {finished || !question ? (
        <section aria-labelledby="set-done" className="space-y-3 rounded-lg border bg-card p-5">
          <h2 id="set-done" className="font-display text-title-s font-semibold">
            Set done
          </h2>
          <p className="text-body">
            {rightFirst} of {questions.length} right first time.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild className="pointer-coarse:h-11">
              <Link to={base}>Back to the pack</Link>
            </Button>
            <Button variant="secondary" onClick={onAgain} className="pointer-coarse:h-11">
              Practise again
            </Button>
          </div>
        </section>
      ) : (
        <QuestionView
          key={question.id}
          question={question}
          number={index + 1}
          total={questions.length}
          conceptTitle={concept?.title ?? ""}
          language={pack.language}
          isLast={index === questions.length - 1}
          onNext={advance}
        />
      )}
    </Page>
  );
}

interface QuestionViewProps {
  question: Question;
  number: number;
  total: number;
  conceptTitle: string;
  language: string;
  isLast: boolean;
  onNext(result: Done): void;
}

type Outcome = Done["outcome"];

function QuestionView({ question, number, total, conceptTitle, language, isLast, onNext }: QuestionViewProps) {
  const { record, base, pack } = usePack();
  const vocabulary = useMemo(() => vocabularyOf(pack.concepts.map((c) => c.title)), [pack.concepts]);
  const { online } = useRuntime();
  const conceptId = question.conceptIds[0]!;
  const started = useRef(Date.now());
  const stemId = `stem-${question.id}`;
  const errorId = `error-${question.id}`;

  const [choice, setChoice] = useState<string | null>(null);
  const [text, setText] = useState("");
  // A written answer can be typed or written by hand; the hand-written page is read back and confirmed as text first.
  const [byHand, setByHand] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [wrongNumber, setWrongNumber] = useState(false);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [revealed, setRevealed] = useState(0);
  const [panel, setPanel] = useState(false);
  const [deviceHint, setDeviceHint] = useState<null | { text: string; badge: React.ReactNode } | "none">(null);
  const [askingHint, setAskingHint] = useState(false);
  const [answerShown, setAnswerShown] = useState(false);

  const passages = useMemo(() => passagesForQuestion(pack, question), [pack, question]);
  const grader = useGrader(question, language, passages);
  const written = question.type === "short" || question.type === "long";
  const scoreRef = useRef<HTMLHeadingElement>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  /** The wrong number last checked, so pressing Check again on it counts nothing more. */
  const lastWrong = useRef<string | null>(null);
  /** A low-confidence device grade is not written until the cloud check settles or the learner moves on, so one answer is one attempt. */
  const pending = useRef<{ outcome: Outcome; confidence: number; ranOn?: "device" | "cloud" } | null>(null);
  const loggedNone = useRef(false);

  const plannedGrade = usePlannedRun(useMemo(() => (written ? gradeTask(question, "", { language }) : null), [written, question, language]));
  const plannedHint = usePlannedRun(useMemo(() => (question.type === "numeric" ? hintTask({ question, attempt: "", earlierHints: [], language }) : null), [question, language]));
  const plannedCloud = usePlannedRun(useMemo(() => (written ? gradeTask(question, "", { language, cloud: true }) : null), [written, question, language]));

  const log = (type: "answered" | "hint_used" | "solution_viewed", extra: { outcome?: Outcome; confidence?: number; ranOn?: "device" | "cloud" } = {}) =>
    record({ conceptId, questionId: question.id, type, ...(extra.outcome ? { outcome: extra.outcome } : {}), ...(extra.confidence !== undefined ? { confidence: extra.confidence } : {}), ...(extra.ranOn ? { ranOn: extra.ranOn } : {}), durationMs: Date.now() - started.current });

  const finish = (result: Outcome, confidence: number) => {
    setOutcome(result);
    setLocked(true);
    void log("answered", { outcome: result, confidence });
  };

  const flushPending = () => {
    const waiting = pending.current;
    pending.current = null;
    if (waiting) void log("answered", waiting);
  };
  // Leaving the question (next, or any other screen) writes the grade that was waiting.
  const flushRef = useRef(flushPending);
  flushRef.current = flushPending;
  useEffect(() => () => flushRef.current(), []);

  const check = async (confirmed?: string) => {
    const answer = confirmed ?? text;
    setError(null);
    if (question.type === "mcq") {
      if (choice === null) {
        setError("Choose an answer first.");
        groupRef.current?.querySelector<HTMLElement>("[role=radio]")?.focus();
        return;
      }
      const marked = markMcq(question, choice);
      finish(marked.outcome, 1);
      const letter = optionLetter(question.options!.indexOf(question.answer));
      announce(marked.outcome === "correct" ? "Correct." : `Wrong. The answer is ${letter}, ${plain(question.answer)}.`);
      setTimeout(() => resultRef.current?.focus(), 0);
      return;
    }
    if (answer.trim() === "") {
      setError(written ? "Write an answer first." : "Write a number first.");
      fieldRef.current?.focus();
      return;
    }
    if (question.type === "numeric") {
      const marked = markNumeric(question, answer);
      if (marked.detail === "no-number") {
        setError("We couldn't read a number in that. Write just the number, for example 12 or 3.5.");
        fieldRef.current?.focus();
        return;
      }
      if (marked.outcome !== "correct" && lastWrong.current === answer.trim()) {
        // The same wrong number again: nothing new to count.
        announce("Not quite.");
        return;
      }
      setAttempts((n) => n + 1);
      if (marked.outcome === "correct") {
        finish("correct", 1);
        announce("Correct.");
        setTimeout(() => resultRef.current?.focus(), 0);
      } else {
        // A wrong number is logged, and the question stays open: a hint for this answer, another try, or the answer.
        lastWrong.current = answer.trim();
        void log("answered", { outcome: "incorrect", confidence: 1 });
        setWrongNumber(true);
        announce("Not quite.");
      }
      return;
    }
    // Written answer: graded against the rubric through the Kernel.
    setAttempts((n) => n + 1);
    setLocked(true);
    const grade = await grader.grade(answer);
    if (grade) {
      setOutcome(grade.outcome);
      if (grade.lowConfidence) pending.current = { outcome: grade.outcome, confidence: grade.confidence, ranOn: grade.ranOn };
      else void log("answered", { outcome: grade.outcome, confidence: grade.confidence, ranOn: grade.ranOn });
      setTimeout(() => scoreRef.current?.focus(), 0);
    } else {
      // Nothing could grade it: one attempt with no grade is written, however often the learner tries again.
      if (!loggedNone.current) {
        loggedNone.current = true;
        void log("answered", { outcome: "none" });
      }
      setLocked(false);
    }
  };

  const checkInCloud = async () => {
    const grade = await grader.checkInCloud(text);
    if (grade) {
      announce("Checked in the cloud.");
      // The cloud's grade is the one that counts, and it is written once, in place of the device's.
      pending.current = null;
      setOutcome(grade.outcome);
      void log("answered", { outcome: grade.outcome, confidence: grade.confidence, ranOn: grade.ranOn });
    }
  };

  const revealHint = () => {
    setRevealed((n) => Math.min(question.hintLadder.length, n + 1));
    setHintsUsed((n) => n + 1);
    void log("hint_used");
  };

  /** A hint written by the device for this wrong answer. It is shown only if it does not contain the answer. */
  const askDeviceHint = async () => {
    setAskingHint(true);
    let candidate: string | null = null;
    let badge: React.ReactNode = null;
    let ranOn: "device" | "cloud" | undefined;
    const kernel = getKernel();
    if (kernel) {
      try {
        const result = await kernel.run(hintTask({ question, attempt: text, earlierHints: question.hintLadder.slice(0, revealed), language, passages }));
        if (result.status === "done") {
          // A hint with a wrong sum in it is not shown: the pack's own hint stands in for it, as for one that leaks the answer.
          candidate = wrongChecks(result.codeChecks).some((c) => c.stage === "after") ? null : tidyHint(result.text);
          ranOn = result.trace.target;
          badge = <RunBadge target={result.trace.target} fellBack={result.trace.fellBack} reason={REASON_SHORT[result.trace.reason]} trace={result.trace} />;
        }
      } catch {
        // No model reachable: the pack's own next hint is used instead.
      }
    }
    const chosen = chooseHint(question, revealed, candidate);
    setAskingHint(false);
    if (!chosen) {
      setDeviceHint("none");
      return;
    }
    if (chosen.rung !== null) setRevealed(chosen.rung + 1);
    setDeviceHint({ text: chosen.text, badge: chosen.fellBack ? null : badge });
    setHintsUsed((n) => n + 1);
    // Only a hint the model wrote counts as AI work; the pack's own ladder hint is not.
    void log("hint_used", chosen.fellBack ? {} : { ranOn });
    announce("Hint ready.");
  };

  const showAnswer = () => {
    setAnswerShown(true);
    setLocked(true);
    setOutcome("incorrect");
    void log("solution_viewed");
  };

  const tryAgain = () => {
    setWrongNumber(false);
    setError(null);
    setText("");
    setDeviceHint(null);
    setTimeout(() => fieldRef.current?.focus(), 0);
  };

  const next = () => {
    flushPending();
    onNext({
      questionId: question.id,
      outcome: outcome ?? "none",
      firstTime: outcome === "correct" && attempts <= 1 && hintsUsed === 0,
    });
  };

  // A–D choose an option only while the options have focus; Enter checks, and after checking Enter goes on.
  const onGroupKey = (event: React.KeyboardEvent) => {
    if (locked) return;
    const index = "abcd".indexOf(event.key.toLowerCase());
    if (event.key.length === 1 && index >= 0 && index < (question.options?.length ?? 0) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      setChoice(question.options![index]!);
      setError(null);
      groupRef.current?.querySelectorAll<HTMLElement>("[role=radio]")[index]?.focus();
    } else if (event.key === "Enter") {
      event.preventDefault();
      void check();
    }
  };
  useEffect(() => {
    if (!locked || question.type !== "mcq") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Enter" && !(event.target as HTMLElement).closest("button, a, input, textarea, [role=dialog]")) next();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  const correctIndex = question.options?.indexOf(question.answer) ?? -1;
  const cardNote =
    outcome && outcome !== "correct" && outcome !== "none"
      ? written
        ? "Added the missed point to your cards."
        : "Added to your cards"
      : null;
  const typeLabel = question.type === "mcq" ? "" : written ? " · written answer" : " · number";

  return (
    <article aria-labelledby={stemId} className="space-y-5 rounded-lg border bg-card p-4 min-[600px]:p-5">
      <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
        <span className="font-medium uppercase tracking-wide">
          Question {number} of {total}
          {typeLabel}
        </span>
        {conceptTitle && <span className="rounded-full border px-2 py-0.5">{conceptTitle}</span>}
      </div>

      <div id={stemId} className="font-serif text-reader">
        <Markdown>{question.stem}</Markdown>
      </div>

      {question.type === "mcq" && (
        <RadioGroup
          ref={groupRef}
          aria-labelledby={stemId}
          aria-describedby={error ? errorId : undefined}
          value={choice ?? ""}
          onValueChange={(value) => {
            setChoice(value);
            setError(null);
          }}
          onKeyDown={onGroupKey}
          disabled={locked}
          aria-disabled={locked || undefined}
          className="gap-2"
        >
          {question.options!.map((option, i) => {
            const isRight = locked && option === question.answer;
            const isWrongChoice = locked && option === choice && option !== question.answer;
            return (
              <label
                key={option}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-3 rounded-md border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  option === choice && !locked && "border-primary bg-primary-soft",
                  isRight && "border-success bg-success-soft",
                  isWrongChoice && "border-destructive bg-destructive-soft",
                  locked && "cursor-default",
                )}
              >
                <RadioGroupItem value={option} aria-label={`${optionLetter(i)}. ${plain(option)}`} />
                <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-sm border text-caption font-medium">
                  {optionLetter(i)}
                </span>
                <span className="min-w-0 flex-1">
                  <Markdown inline>{option}</Markdown>
                </span>
                {isRight && (
                  <span className="inline-flex items-center gap-1 text-body font-medium text-success">
                    <CircleCheck aria-hidden className="size-4" />
                    {choice === option ? "Correct" : "Correct answer"}
                  </span>
                )}
                {isWrongChoice && (
                  <span className="inline-flex items-center gap-1 text-body font-medium text-destructive">
                    <CircleX aria-hidden className="size-4" />
                    Your answer
                  </span>
                )}
              </label>
            );
          })}
        </RadioGroup>
      )}

      {question.type === "numeric" && (
        <div className="space-y-2">
          <label htmlFor={`answer-${question.id}`} className="text-body font-medium">
            Your answer
          </label>
          <Input
            id={`answer-${question.id}`}
            ref={fieldRef}
            inputMode="decimal"
            autoComplete="off"
            value={text}
            disabled={locked}
            aria-invalid={error ? true : undefined}
            aria-describedby={[error ? errorId : null, `dictation-${question.id}`].filter(Boolean).join(" ")}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (!locked) void check();
              }
            }}
            className="max-w-xs pointer-coarse:h-11"
          />
        </div>
      )}

      {written && byHand && grader.ui.status === "idle" && (
        <InkAnswer
          storageKey={`learningOs.ink.v1.practice.${question.id}`}
          disabled={locked}
          onTypeInstead={() => setByHand(false)}
          onConfirmed={(answer) => {
            setText(answer);
            setByHand(false);
            void check(answer);
          }}
        />
      )}

      {written && !byHand && (
        <div className="space-y-2">
          <label htmlFor={`answer-${question.id}`} className="text-body font-medium">
            Your answer
          </label>
          <Textarea
            id={`answer-${question.id}`}
            ref={fieldRef}
            rows={question.type === "long" ? 8 : 4}
            value={text}
            disabled={grader.ui.status === "checking" || grader.ui.status === "graded"}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void check();
              }
            }}
          />
          <DictationMic
            fieldKey={`practice.${pack.id}.${question.id}`}
            statusId={`dictation-${question.id}`}
            vocabulary={vocabulary}
            language={language}
            apply={(update) => {
              setText(update);
              setError(null);
            }}
            disabled={grader.ui.status === "checking" || grader.ui.status === "graded"}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-caption text-muted-foreground">Press Ctrl+Enter to check. Nothing is submitted by voice.</p>
            {grader.ui.status === "idle" && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setByHand(true)} className="pointer-coarse:h-11">
                <PenLine aria-hidden />
                Write by hand
              </Button>
            )}
          </div>
        </div>
      )}

      {error && (
        <p id={errorId} role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}

      {/* Numeric: the answer was wrong, and the question is still open. */}
      {question.type === "numeric" && wrongNumber && !locked && (
        <div className="space-y-3 rounded-md border bg-muted p-3">
          <p className="inline-flex items-center gap-2 font-medium">
            <CircleX aria-hidden className="size-4 text-destructive" />
            Not quite.
          </p>
          {deviceHint === "none" && <p className="text-body text-muted-foreground">There are no more hints for this one. You can try again or show the answer.</p>}
          {deviceHint && deviceHint !== "none" && (
            <div className="space-y-2" aria-live="polite">
              <p className="text-caption font-medium text-muted-foreground">Hint for your answer</p>
              <Markdown>{deviceHint.text}</Markdown>
              {deviceHint.badge}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={tryAgain} className="pointer-coarse:h-11">
              Try again
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void askDeviceHint()} disabled={askingHint} className="pointer-coarse:h-11">
              <Lightbulb aria-hidden />
              {askingHint ? "Writing a hint…" : "Hint for my answer"}
            </Button>
            <Button size="sm" variant="ghost" onClick={showAnswer} className="pointer-coarse:h-11">
              Show the answer
            </Button>
          </div>
          {plannedHint === "device" || plannedHint === "cloud" ? <RunHint target={plannedHint} /> : <span className="text-caption text-muted-foreground">No model available here: the next hint from the pack is used.</span>}
        </div>
      )}

      {/* Finished: mcq and numeric results. */}
      {locked && !written && (
        <p ref={resultRef} tabIndex={-1} role="status" className="outline-none">
          {outcome === "correct" ? (
            <span className="inline-flex items-center gap-2 font-medium text-success">
              <CircleCheck aria-hidden className="size-5" />
              Correct.
            </span>
          ) : (
            <span className="inline-flex flex-wrap items-center gap-2 font-medium text-destructive">
              <CircleX aria-hidden className="size-5" />
              {question.type === "mcq" ? (
                <>
                  Wrong. The answer is {optionLetter(correctIndex)}, <Markdown inline>{question.answer}</Markdown>
                </>
              ) : (
                <>
                  {answerShown ? "The answer is" : "Not quite. The answer is"} <Markdown inline>{question.answer}</Markdown>
                </>
              )}
            </span>
          )}
        </p>
      )}

      {/* Written: checking, the graded rubric, or why it could not be graded. */}
      {written && grader.ui.status === "checking" && (
        <p role="status" className="flex items-center gap-2 text-body text-muted-foreground">
          <span aria-hidden className="inline-flex gap-1">
            {[0, 1, 2].map((dot) => (
              <span key={dot} className="size-1.5 rounded-full bg-muted-foreground motion-safe:animate-pulse" style={{ animationDelay: `${dot * 150}ms` }} />
            ))}
          </span>
          {grader.ui.target === "device" ? "Checking against the rubric on this device…" : "Asking the cloud…"}
        </p>
      )}
      {written && grader.ui.status === "graded" && <RubricResult ref={scoreRef} ui={grader.ui} cloudAvailable={plannedCloud === "cloud"} offline={!online} onCheckInCloud={() => void checkInCloud()} />}
      {written && grader.ui.status === "graded" && !isEnglish(language) && (
        <p className="text-caption text-muted-foreground">On-device answers are in English, so the cloud answered this one.</p>
      )}
      {written && grader.ui.status === "failed" && (
        <div role="status" className="space-y-3 rounded-md border bg-muted p-3">
          <p className="text-body">Couldn't grade this one. Try again.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void check()} className="pointer-coarse:h-11">
              Try again
            </Button>
            <Button size="sm" variant="ghost" onClick={next} className="pointer-coarse:h-11">
              {isLast ? "Finish for now" : "Skip for now"}
            </Button>
          </div>
        </div>
      )}
      {written && grader.ui.status === "unavailable" && (
        <div role="status" className="space-y-3 rounded-md border bg-muted p-3">
          <p className="text-body">
            {grader.ui.why === "offline" && "You're offline and this device can't grade written answers yet. Check it when you're back online, or skip this one for now."}
            {grader.ui.why === "allowance" && "Your workspace has used today's cloud allowance, and this device can't grade written answers. You can skip this one for now."}
            {grader.ui.why === "device-only" && "Your workspace keeps answers on your device, and this device can't grade written answers. You can skip this one for now."}
            {grader.ui.why === "no-model" && "Grading isn't available right now. You can skip this one for now."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => void check()} className="pointer-coarse:h-11">
              Try again
            </Button>
            <Button size="sm" variant="ghost" onClick={next} className="pointer-coarse:h-11">
              {isLast ? "Finish for now" : "Skip for now"}
            </Button>
          </div>
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <div className="flex flex-wrap items-center gap-3">
          {!locked && question.hintLadder.length > 0 && (
            <Button variant="link" className="h-auto p-0 pointer-coarse:h-11" onClick={() => setPanel(true)}>
              Show a hint
            </Button>
          )}
          {cardNote && (
            <Link to={cardsPath(base)} className="inline-flex items-center gap-1.5 text-body text-muted-foreground underline-offset-4 hover:underline">
              <Layers aria-hidden className="size-4" />
              {cardNote}
            </Link>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {written && !byHand && !locked && grader.ui.status !== "checking" && (
            <span>
              {plannedGrade === "blocked" ? (
                <span className="text-caption text-muted-foreground">Needs a connection or an on-device model. Your answer is kept.</span>
              ) : plannedGrade === "queued" ? null : (
                <RunHint target={plannedGrade} />
              )}
            </span>
          )}
          {!locked && !(written && byHand) && !(question.type === "numeric" && wrongNumber) && grader.ui.status !== "checking" && (
            <Button onClick={() => void check()} className="pointer-coarse:h-11">
              Check
            </Button>
          )}
          {locked && outcome !== null && (
            <Button onClick={next} className="pointer-coarse:h-11">
              {isLast ? "Finish" : "Next question"}
            </Button>
          )}
          {question.type === "numeric" && wrongNumber && !locked && (
            <Button onClick={() => void check()} variant="secondary" className="pointer-coarse:h-11">
              Check
            </Button>
          )}
        </div>
      </footer>

      <HintPanel open={panel} onOpenChange={setPanel} ladder={question.hintLadder} revealed={revealed} onReveal={revealHint} />
    </article>
  );
}

function NothingToPractise({ base }: { base: string }) {
  useTitle("Practice");
  return (
    <Page width="reader">
      <h1 tabIndex={-1} className="font-display text-title-m font-semibold outline-none">
        No questions here yet
      </h1>
      <p className="text-body text-muted-foreground">This concept has no practice questions in the pack.</p>
      <Button asChild className="pointer-coarse:h-11">
        <Link to={base}>Back to the pack</Link>
      </Button>
    </Page>
  );
}
