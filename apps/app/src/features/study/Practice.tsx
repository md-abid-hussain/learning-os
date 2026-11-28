import type { Trace } from "@learning-os/kernel";
import type { Question } from "@learning-os/schema";
import { cloudDidNotAnswer, isFallback } from "@/kernel/fallbackNote";
import { ChevronDown, CircleCheck, CircleDashed, CircleX, Lightbulb } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { ShimmerLines } from "@/components/fx";
import { Segmented } from "@/components/ui/segmented";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { ResultChip } from "@/features/route";
import { announce } from "@/kernel/live";
import { trackedKernel } from "@/kernel/runtime";
import { langAttrs } from "@/lib/language";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { hintHasWrongSum, hintTask, tidyHint, type CriterionStatus } from "./lib/grading";
import { chooseHint, safeLadder } from "./lib/hintLeak";
import { readDraft, writeDraft } from "./lib/draft";
import { whyFor } from "./lib/explanation";
import { markMcq, markNumeric, optionLetter } from "./lib/marking";
import { packPassages } from "./lib/passages";
import { buildSet } from "./lib/practiceSet";
import { cardsPath } from "./lib/paths";
import { restatesCriterion } from "./lib/gradeText";
import { useGrader } from "./lib/useGrader";
import { usePack } from "./PackLayout";
import { useUid } from "./lib/useStudyDeps";
import { InkAnswer } from "./ui/InkAnswer";
import { personalKey } from "@/data/device";
import { MicButton } from "@/features/voice/MicButton";
import { insertDictated, vocabularyOf } from "@/features/voice/lib/dictation";

type Outcome = "correct" | "partial" | "incorrect";

/**
 * Practice: a set of the unit's questions (or one concept's). Multiple choice and numeric answers are marked in code; written
 * answers are graded against the rubric by the Kernel, on the device when it can, with the cloud as a second opinion the
 * learner asks for. Hints come one rung at a time and never contain the answer. Every attempt is written to the local log.
 */
export function Component() {
  const { setId } = useParams();
  return <PracticeSession key={setId ?? "all"} setId={setId} />;
}

function PracticeSession({ setId }: { setId: string | undefined }) {
  const { pack, base, state } = usePack();
  useTitle(pack.title, usePack().courseTitle);
  // The set is picked once when the session opens, so it does not reshuffle under the learner as their answers change it.
  const set = useMemo(() => buildSet(pack, state, setId), [pack.id, setId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [at, setAt] = useState(0);
  const [results, setResults] = useState<Outcome[]>([]);

  if (!set || set.questions.length === 0) {
    return (
      <div className="mx-auto flex w-full max-w-[720px] flex-col items-start gap-3">
        <h1 className="text-h1 font-semibold">No questions here</h1>
        <p className="text-ink-2">This concept has no practice questions yet.</p>
        <Button asChild>
          <Link to={base}>Back to the unit</Link>
        </Button>
      </div>
    );
  }
  const question = set.questions[at];
  if (!question) return <Summary title={set.title} results={results} base={base} />;
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4">
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 className="text-h3 font-semibold">{set.title}</h1>
          <span className="whitespace-nowrap text-small text-ink-2">
            Question {at + 1} of {set.questions.length}
          </span>
        </div>
        <span aria-hidden="true" className="block h-1 rounded-[2px] bg-surface-2">
          <span className="block h-1 rounded-[2px] bg-ink" style={{ width: `${(at / set.questions.length) * 100}%` }} />
        </span>
      </div>
      <QuestionCard
        key={question.id}
        question={question}
        last={at === set.questions.length - 1}
        onNext={(o) => {
          setResults((r) => [...r, o]);
          setAt((n) => n + 1);
        }}
      />
    </div>
  );
}

function Summary({ title, results, base }: { title: string; results: Outcome[]; base: string }) {
  const correct = results.filter((r) => r === "correct").length;
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col items-start gap-3">
      <h1 className="text-h1 font-semibold">{title}: done</h1>
      <p className="text-body text-ink-2">
        {correct} of {results.length} right. Every answer is saved: the questions you missed come back as cards, and your map updates.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to={cardsPath(base)}>Review cards</Link>
        </Button>
        <Button variant="outline" asChild>
          <Link to={base}>Back to the unit</Link>
        </Button>
      </div>
    </div>
  );
}

const STATUS_ICON: Record<CriterionStatus, typeof CircleCheck> = { met: CircleCheck, partly: CircleDashed, missed: CircleX };
const STATUS_WORD: Record<CriterionStatus, string> = { met: "Met", partly: "Partly", missed: "Missed" };
const STATUS_TONE: Record<CriterionStatus, string> = { met: "text-success", partly: "text-ink", missed: "text-warn" };
const ANSWER_MODES = [
  { value: "type", label: "Type" },
  { value: "ink", label: "Write" },
] as const;

function QuestionCard({ question, last, onNext }: { question: Question; last: boolean; onNext: (o: Outcome) => void }) {
  const { pack, record } = usePack();
  const uid = useUid();
  const conceptId = question.conceptIds[0]!;
  const passages = useMemo(() => packPassages(pack, question.conceptIds), [pack, question.conceptIds]);
  const grader = useGrader(question, pack.language, passages);
  const vocabulary = useMemo(() => vocabularyOf(pack.concepts.map((c) => c.title)), [pack.concepts]);
  const started = useRef(Date.now());
  const [choice, setChoice] = useState<string | null>(null);
  // The question's hints that do not give the answer away; every hint shown comes from this list.
  const ladder = useMemo(() => safeLadder(question), [question]);
  const [text, setText] = useState(() => (question.type === "short" || question.type === "long" ? readDraft(uid, pack.id, question.id) : ""));
  // A written answer is typed or handwritten; handwriting is read back as text for the learner to confirm before it is marked.
  const [mode, setMode] = useState<"type" | "ink">("type");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [wrongNumber, setWrongNumber] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(0);
  const [deviceHint, setDeviceHint] = useState<{ text: string; trace: Trace | null } | "none" | null>(null);
  const [askingHint, setAskingHint] = useState(false);
  const [hintFellBack, setHintFellBack] = useState(false);
  const [shown, setShown] = useState(false);
  const lastWrong = useRef<string | null>(null);
  const written = question.type === "short" || question.type === "long";
  const locked = outcome !== null || shown;
  /** Settled as right (a choice, a number, or a grade with full marks): the hints did their job, so no hint is offered or kept on screen. */
  const settledRight = outcome === "correct" || (grader.ui.status === "graded" && grader.ui.grade.outcome === "correct");
  const why = useMemo(() => whyFor(pack, question), [pack, question]);
  // The draft of a written answer is kept while the question is open (including when nothing could mark it, and while a
  // low-confidence grade waits to be accepted) and dropped only once the grade is written: see `clearDraft`.
  useEffect(() => {
    if (written && !locked) writeDraft(uid, pack.id, question.id, text);
  }, [text, locked]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearDraft = () => {
    if (written) writeDraft(uid, pack.id, question.id, "");
  };

  const log = (type: "answered" | "hint_used" | "solution_viewed", extra: { outcome?: Outcome; confidence?: number; ranOn?: "device" | "cloud" } = {}) =>
    record({ conceptId, questionId: question.id, type, ...(extra.outcome ? { outcome: extra.outcome } : {}), ...(extra.confidence !== undefined ? { confidence: extra.confidence } : {}), ...(extra.ranOn ? { ranOn: extra.ranOn } : {}), durationMs: Date.now() - started.current });

  const finish = (o: Outcome, confidence = 1) => {
    setOutcome(o);
    void log("answered", { outcome: o, confidence });
    announce(o === "correct" ? "Correct." : o === "partial" ? "Partly right." : "Not right.");
  };

  const check = async (override?: string) => {
    const answerText = override ?? text;
    setError(null);
    if (question.type === "mcq") {
      if (choice === null) return setError("Choose an answer first.");
      return finish(markMcq(question, choice).outcome);
    }
    if (answerText.trim() === "") return setError(written ? "Write an answer first." : "Write a number first.");
    if (question.type === "numeric") {
      const marked = markNumeric(question, answerText);
      if (marked.detail === "no-number") return setError("We could not read a number in that. Write just the number, for example 12 or 3.5.");
      if (marked.outcome === "correct") return finish("correct");
      // The same wrong number again is nothing new to count.
      if (lastWrong.current === answerText.trim()) {
        setWrongNumber(true);
        announce("Not quite.");
        return;
      }
      lastWrong.current = answerText.trim();
      // A wrong number is logged and the question stays open: a hint, another try, or the answer.
      void log("answered", { outcome: "incorrect", confidence: 1 });
      setWrongNumber(true);
      announce("Not quite.");
      return;
    }
    announce("Marking your answer.");
    const grade = await grader.grade(answerText);
    if (grade) {
      // The result card mounts with its text, which a screen reader does not reliably read: say it once here.
      announce(`${grade.earned} out of ${grade.available}. ${grade.feedback}${grade.lowConfidence ? " The device was not sure." : ""}`);
      setOutcome(grade.outcome);
      // The grade is written once it is settled: a low-confidence one waits for the learner to accept or ask the cloud.
      if (!grade.lowConfidence) {
        void log("answered", { outcome: grade.outcome, confidence: grade.confidence, ranOn: grade.ranOn });
        clearDraft();
      } else pending.current = { outcome: grade.outcome, confidence: grade.confidence, ranOn: grade.ranOn };
    } else announce("This answer could not be marked now. Compare it with the answer instead.");
  };
  const pending = useRef<{ outcome: Outcome; confidence: number; ranOn?: "device" | "cloud" } | null>(null);
  const flush = () => {
    const waiting = pending.current;
    pending.current = null;
    if (waiting) {
      void log("answered", waiting);
      clearDraft();
    }
  };
  // Leaving the question by any route writes the grade that was waiting.
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => flushRef.current(), []);

  const cloud = async () => {
    const grade = await grader.checkInCloud(text);
    if (grade) {
      pending.current = null;
      setOutcome(grade.outcome);
      void log("answered", { outcome: grade.outcome, confidence: grade.confidence, ranOn: grade.ranOn });
      clearDraft();
      announce("Checked in the cloud.");
    }
  };

  const nextHint = () => {
    setRevealed((n) => Math.min(ladder.length, n + 1));
    void log("hint_used");
  };

  /** A hint written for this wrong answer by the device. It is shown only if it does not contain the answer. */
  const askHint = async (settled = false) => {
    setAskingHint(true);
    setHintFellBack(false);
    let candidate: string | null = null;
    let trace: Trace | null = null;
    const kernel = trackedKernel();
    if (kernel) {
      try {
        const result = await kernel.run(hintTask({ question, attempt: text, earlierHints: ladder.slice(0, revealed), language: pack.language, passages, onWait: (wait) => isFallback(wait) && setHintFellBack(true) }));
        if (result.status === "done") {
          candidate = hintHasWrongSum(result.codeChecks) ? null : tidyHint(result.text);
          trace = result.trace;
        }
      } catch {
        // No model reachable: the pack's own next hint is used instead.
      }
    }
    const chosen = chooseHint({ ...question, hintLadder: ladder }, revealed, candidate);
    setAskingHint(false);
    if (!chosen) return setDeviceHint("none");
    if (chosen.rung !== null) setRevealed(chosen.rung + 1);
    setDeviceHint({ text: chosen.text, trace: chosen.fellBack ? null : trace });
    // A hint asked for after the answer was settled is a study aid, not part of an attempt: the answer is already written, so
    // there is no credit left for it to lower, and it must not count against the next attempt at this question (S3.5).
    if (!settled) void log("hint_used", chosen.fellBack ? {} : { ranOn: trace?.target });
    announce("Hint ready.");
  };

  const showAnswer = () => {
    flush();
    clearDraft();
    setShown(true);
    setOutcome("incorrect");
    void log("solution_viewed");
  };

  const grading = grader.ui;
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Question" {...langAttrs(pack.language)} className="flex flex-col gap-3.5 rounded-[12px] border border-line p-[clamp(18px,3vw,24px)]">
        <Chip tone="outline" className="self-start">
          {question.type === "mcq" ? "Choose one" : question.type === "numeric" ? "Number" : "Written"}
        </Chip>
        <div className="font-reading text-reading">
          <Markdown>{question.stem}</Markdown>
        </div>

        {question.type === "mcq" && question.options && (
          <div
            role="radiogroup"
            aria-label="Answers"
            className="flex flex-col gap-2"
            onKeyDown={(e) => {
              // The radio-group pattern (S3.5): one tab stop, arrows move and choose, A to D choose directly, Enter checks.
              if (locked || e.ctrlKey || e.metaKey || e.altKey) return;
              const options = question.options!;
              const at = Math.max(0, options.findIndex((x) => x === choice));
              const move = (to: number) => {
                e.preventDefault();
                setChoice(options[to]!);
                e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus();
              };
              if (e.key === "ArrowDown" || e.key === "ArrowRight") move((at + 1) % options.length);
              else if (e.key === "ArrowUp" || e.key === "ArrowLeft") move((at - 1 + options.length) % options.length);
              else if (/^[a-d]$/i.test(e.key) && e.key.toLowerCase().charCodeAt(0) - 97 < options.length) move(e.key.toLowerCase().charCodeAt(0) - 97);
              else if (e.key === "Enter" && choice !== null) {
                e.preventDefault();
                void check();
              }
            }}
          >
            {question.options.map((o, i) => {
              const right = locked && o === question.answer;
              const wrong = locked && choice === o && o !== question.answer;
              return (
                <button
                  key={o}
                  type="button"
                  role="radio"
                  aria-checked={choice === o}
                  tabIndex={choice === o || (choice === null && i === 0) ? 0 : -1}
                  disabled={locked}
                  onClick={() => setChoice(o)}
                  className={cn(
                    "flex items-start gap-3 rounded-[10px] border p-3 text-left text-body disabled:cursor-default",
                    choice === o ? "border-ink bg-surface-2" : "border-line hover:bg-surface-2",
                    right && "border-success bg-surface-2",
                    wrong && "border-danger",
                  )}
                >
                  <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-[6px] bg-surface-2 text-caption font-medium">{optionLetter(i)}</span>
                  <span className="min-w-0 flex-1">
                    <Markdown inline>{o}</Markdown>
                  </span>
                  {right && <span className="text-small text-success">Right answer</span>}
                  {wrong && <span className="text-small text-danger">Your answer</span>}
                </button>
              );
            })}
          </div>
        )}

        {question.type !== "mcq" && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <label htmlFor="answer" className="text-small text-ink-2">
                {written ? "Your answer, in your own words" : "Your answer"}
              </label>
              {written && !locked && grading.status !== "checking" && <Segmented size="sm" label="How to answer" options={ANSWER_MODES} value={mode} onChange={setMode} />}
            </div>
            {written && mode === "ink" ? (
              <InkAnswer
                storageKey={personalKey("learningOs.ink.v2", pack.id, question.id)}
                disabled={locked || grading.status === "checking"}
                onTypeInstead={() => setMode("type")}
                onConfirmed={(answer) => {
                  setText(answer);
                  setMode("type");
                  void check(answer);
                }}
              />
            ) : written ? (
              <textarea id="answer" value={text} onChange={(e) => setText(e.target.value)} disabled={locked || grading.status === "checking"} rows={3} className="block w-full resize-y rounded-[10px] border border-line bg-paper px-3 py-2.5 text-body" />
            ) : (
              <input id="answer" value={text} onChange={(e) => { setText(e.target.value); setWrongNumber(false); }} disabled={locked} inputMode="decimal" autoComplete="off" onKeyDown={(e) => e.key === "Enter" && void check()} className="h-10 rounded-[10px] border border-line bg-paper px-3 text-body" />
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-small text-danger">
            {error}
          </p>
        )}
        {/* A wrong number keeps the question open; without this line nothing on screen changed. Spoken by `announce`, so no live role. */}
        {wrongNumber && !locked && <p className="text-small text-danger">Not quite. Try again, ask for a hint, or show the answer.</p>}
      </section>

      {!locked && (
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void check()} disabled={grading.status === "checking"}>
            {grading.status === "checking" ? "Checking…" : "Check"}
          </Button>
          {written && mode === "type" && (
            <MicButton
              label="Speak your answer"
              language={pack.language}
              vocabulary={vocabulary}
              onText={(spoken) => {
                setText((previous) => insertDictated(previous, spoken));
                announce("Your words were added to the answer.");
              }}
            />
          )}
          {ladder.length > revealed && !settledRight && (
            <Button variant="outline" onClick={nextHint}>
              <Lightbulb aria-hidden="true" className="size-4" /> Hint {revealed + 1} of {ladder.length}
            </Button>
          )}
          {(wrongNumber || (written && grading.status === "graded" && outcome !== "correct")) && (
            <Button variant="outline" disabled={askingHint} onClick={() => void askHint()}>
              {askingHint ? (hintFellBack ? cloudDidNotAnswer("Writing a hint") : "Writing a hint…") : "Hint for my answer"}
            </Button>
          )}
          <Button variant="ghost" onClick={showAnswer}>
            Show the answer
          </Button>
        </div>
      )}

      {grading.status === "checking" && (
        <div>
          <p className="mb-2 text-small text-ink-2">{grading.fellBack ? cloudDidNotAnswer("Marking") : grading.target === "device" ? "Marking on this device…" : "Marking in the cloud…"}</p>
          <ShimmerLines lines={3} />
        </div>
      )}
      {grading.status === "failed" && <p className="text-danger">The check did not return a usable result. Try again, or compare with the answer below.</p>}
      {grading.status === "unavailable" && (
        <p className="text-ink-2">
          {grading.why === "offline" ? "You are offline and nothing on this device can mark this." : grading.why === "allowance" ? "Today's cloud allowance is used up." : "This answer needs a model that is not available right now."} Your answer is kept: compare it with the answer instead.
        </p>
      )}

      {revealed > 0 && !settledRight && (
        <ol aria-label="Hints" className="flex flex-col gap-2">
          {ladder.slice(0, revealed).map((h, i) => (
            <li key={i} className="rounded-[10px] bg-surface-2 px-3.5 py-3 text-small">
              <span className="mr-2 font-medium">Hint {i + 1}</span>
              <Markdown inline>{h}</Markdown>
            </li>
          ))}
        </ol>
      )}
      {deviceHint && !settledRight && (
        <div aria-live="polite" className="rounded-[10px] bg-surface-2 px-3.5 py-3 text-small">
          {deviceHint === "none" ? (
            "There are no more hints for this one. Try again, or show the answer."
          ) : (
            <>
              <Markdown>{deviceHint.text}</Markdown>
              {deviceHint.trace && <ResultChip trace={deviceHint.trace} className="mt-2" />}
            </>
          )}
        </div>
      )}

      {grading.status === "graded" && (
        <section aria-label="Marks" aria-live="polite" className="flex flex-col gap-3 rounded-[12px] border border-line px-[18px] py-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-h1 font-semibold tracking-[-0.02em] tabular-nums">
              {grading.grade.earned} / {grading.grade.available}
            </span>
            <ResultChip trace={grading.trace} />
            {grading.grade.lowConfidence && <Chip tone="outline">The device was not sure</Chip>}
          </div>
          <p className="text-body">{grading.grade.feedback}</p>
          <ul aria-label="Marks by part" className="flex flex-col">
            {grading.grade.criteria.map((c) => {
              const Icon = STATUS_ICON[c.status];
              return (
                <li key={c.id} className="flex items-start gap-2.5 border-t border-line py-2.5">
                  <Icon aria-hidden="true" strokeWidth={1.75} className={cn("mt-0.5 size-4 shrink-0", STATUS_TONE[c.status])} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex justify-between gap-3 text-body">
                      <span className="min-w-0 font-medium">
                        <Markdown inline>{c.description}</Markdown>
                      </span>
                      <span className="shrink-0 text-caption text-ink-2 tabular-nums">
                        {c.marks}/{c.available}
                      </span>
                    </span>
                    <span className="text-small text-ink-2">
                      <span className={cn("font-medium", STATUS_TONE[c.status])}>{STATUS_WORD[c.status]}.</span>
                      {restatesCriterion(c.reason, c.description) ? null : (
                        <>
                          {" "}
                          <Markdown inline>{c.reason}</Markdown>
                        </>
                      )}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
          {grading.cloud !== "done" && grading.grade.lowConfidence && grading.trace.target === "device" && (
            <Button variant="outline" size="sm" className="self-start" disabled={grading.cloud === "checking"} onClick={() => void cloud()}>
              {grading.cloud === "checking" ? "Asking the cloud…" : "Check with the cloud"}
            </Button>
          )}
          {written && outcome !== "correct" && !shown && deviceHint === null && (
            <Button variant="outline" size="sm" className="self-start" disabled={askingHint} onClick={() => void askHint(true)}>
              {askingHint ? (hintFellBack ? cloudDidNotAnswer("Writing a hint") : "Writing a hint…") : "Hint for my answer"}
            </Button>
          )}
          {grading.cloud === "unavailable" && <p className="text-small text-ink-2">The cloud is not reachable right now. The device's marks stand.</p>}
          {grading.cloud === "failed" && <p className="text-small text-danger">The cloud check did not work. The device's marks stand.</p>}
        </section>
      )}

      {locked && (
        <div aria-live="polite" className="flex flex-col gap-4">
          {question.type !== "mcq" || shown || (outcome !== "correct" && !why) ? (
            <section aria-label={written ? "A good answer" : "The answer"} className="flex flex-col gap-2 rounded-[12px] border border-line px-[18px] py-4">
              <h2 className="text-small font-semibold">{written ? "A good answer" : "The answer"}</h2>
              <div className="font-reading text-[16px] leading-[26px]">
                <Markdown>{question.answer}</Markdown>
              </div>
            </section>
          ) : null}
          {outcome && !written && (
            <p className={cn("text-body font-medium", outcome === "correct" ? "text-success" : "text-danger")}>
              {outcome === "correct" ? "Correct." : "Not quite."}
              {outcome !== "correct" && <span className="ml-2 text-small font-normal text-ink-2">Added to your cards.</span>}
            </p>
          )}
          {outcome !== "correct" && why && (
            <details className="group rounded-[12px] border border-line">
              <summary className="flex h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-small font-medium [&::-webkit-details-marker]:hidden">
                <span>Why: a worked example</span>
                <ChevronDown aria-hidden="true" strokeWidth={1.75} className="size-4 text-ink-2 group-open:rotate-180" />
              </summary>
              <div className="flex flex-col gap-2 border-t border-line px-4 py-3 text-small">
                <Markdown>{why.problem}</Markdown>
                <ol className="flex list-decimal flex-col gap-1.5 pl-5">
                  {why.steps.map((step, i) => (
                    <li key={i}>
                      <Markdown inline>{step}</Markdown>
                    </li>
                  ))}
                </ol>
              </div>
            </details>
          )}
          <Button
            className="mt-1 self-start"
            autoFocus
            onClick={() => {
              flush();
              onNext(outcome ?? "incorrect");
            }}
          >
            {last ? "Finish" : "Next question"}
          </Button>
        </div>
      )}
    </div>
  );
}

