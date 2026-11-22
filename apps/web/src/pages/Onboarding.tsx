import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { useAuth } from "@/auth/AuthProvider";
import { deviceView } from "@/ai/deviceView";
import { getKernel, prepareDevice, useRuntime } from "@/ai/runtime";
import { ModelStatus } from "@/components/ai/ModelStatus";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { announce } from "@/lib/live";
import { isPhoneDevice } from "@/lib/platform";
import { useTitle } from "@/lib/useTitle";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { RunBadge } from "@/components/ai/RunBadge";
import { MasteryMeter } from "@/components/study/MasteryMeter";
import { Card, CardContent } from "@/components/ui/card";
import { clearHeldWritten, heldFromResult, rememberHeldWritten } from "@/study/heldWritten";
import { GOAL_MINUTES, readGoal, writeGoal } from "@/study/goal";
import { gradeAnswer, gradeTask, gradingStatusLine } from "@/study/grading";
import { conceptRows } from "@/study/overview";
import type { TodayInput } from "@/study/today";
import { isOnboardingStep, quickCheck, type OnboardingStep } from "@/study/onboarding";
import {
  countsAsSkip,
  deviceStepSeenKey,
  goalContinueStep,
  isSkippedAll,
  recordsStudyAnswer,
  shouldSkipDeviceStep,
  showDesktopNotNow,
  startStepLead,
  writtenSubmitAction,
  type PacksStatus,
  type QuickCheckResult,
} from "./onboardingLead";
import { applyEvent, type StudyEvent } from "@learning-os/learner-model";
import { stateDocId } from "@learning-os/schema";
import { loadStudyState, recordStudyEvent } from "@/study/learner";
import { useStudyDeps } from "@/study/useStudyDeps";
import { useWorkspaceStudy } from "@/study/useWorkspaceStudy";
import { usePolicy } from "@/workspace/policyStore";
import { Page, PageHead } from "./Page";

const STEP_INDEX: Record<OnboardingStep, number> = { device: 1, goal: 2, "quick-check": 3, start: 4 };

interface PendingAnswer {
  packId: string;
  conceptId: string;
  questionId: string;
  outcome: "correct" | "partial" | "incorrect";
  ranOn?: "device" | "cloud";
}

interface GoalDraft {
  habit: boolean;
  label: string;
  date: string;
  minutes: number;
}

/**
 * Onboarding (S3.2): get the device ready, record a goal, then a short multiple-choice check with no model call.
 * Written questions are left out. The result is a starting point, not a score.
 */
export function Onboarding() {
  const { step: raw } = useParams();
  const { workspace } = useWorkspace();
  if (!isOnboardingStep(raw)) return <Navigate to={`/w/${workspace.id}/onboarding/device`} replace />;
  return <Steps step={raw} />;
}

function Steps({ step }: { step: OnboardingStep }) {
  useTitle("Get started");
  const { workspace } = useWorkspace();
  const { user } = useAuth();
  const navigate = useNavigate();
  const study = useWorkspaceStudy(workspace);
  const deps = useStudyDeps();
  const packs = study.status === "ready" ? study.inputs.map((input) => input.pack) : [];
  const policy = usePolicy();
  const runtime = useRuntime();
  const askWritten = !policy.policy.deviceOnly || runtime.device === "ready";
  const questions = useMemo(() => quickCheck(packs, 8, askWritten), [study, askWritten]);
  const [known, setKnown] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [ungraded, setUngraded] = useState(0);
  const [round, setRound] = useState(0);
  const [answers, setAnswers] = useState<PendingAnswer[]>([]);
  const [goalDraft, setGoalDraft] = useState<GoalDraft>({ habit: false, label: "", date: "", minutes: 30 });
  const base = `/w/${workspace.id}/onboarding`;
  const go = (next: OnboardingStep | "today") => {
    announce(next === "today" ? "Today" : `Step ${STEP_INDEX[next]} of 4`);
    navigate(next === "today" ? `/w/${workspace.id}/today` : `${base}/${next}`);
  };

  useEffect(() => {
    document.querySelector<HTMLElement>("#stage h1")?.focus();
  }, [step]);

  return (
    <Page>
      <p className="text-caption font-medium text-muted-foreground">Step {STEP_INDEX[step]} of 4</p>
      <Progress value={(STEP_INDEX[step] / 4) * 100} aria-label="Setup progress" />
      {step === "device" && <DeviceStep key={workspace.id} workspaceId={workspace.id} onNext={() => go("goal")} />}
      {step === "goal" && (
        <GoalStep
          draft={goalDraft}
          onDraft={setGoalDraft}
          uid={user?.uid ?? ""}
          workspaceId={workspace.id}
          packsStatus={study.status}
          onBack={() => go("device")}
          onNext={() => {
            const next = goalContinueStep(study.status, questions.length);
            if (next) go(next);
          }}
        />
      )}
      {step === "quick-check" && (
        <CheckStep
          key={round}
          questions={questions}
          onAnswer={(result, item, ranOn, held) => {
            if (result === "correct") setKnown((count) => count + 1);
            if (countsAsSkip(result)) setSkipped((count) => count + 1);
            if (result === "ungraded") setUngraded((count) => count + 1);
            if (recordsStudyAnswer(result)) {
              const outcome = result === "correct" ? "correct" : result === "partial" ? "partial" : "incorrect";
              setAnswers((current) => [...current, { packId: item.packId, conceptId: item.conceptId, questionId: item.questionId, outcome, ...(ranOn ? { ranOn } : {}) }]);
            }
            if (held && user?.uid) {
              rememberHeldWritten(sessionStorage, user.uid, workspace.id, {
                questionId: item.questionId,
                packId: item.packId,
                conceptId: item.conceptId,
                text: held.text,
                ...(held.jobId ? { jobId: held.jobId } : {}),
              });
            }
          }}
          onNext={() => go("start")}
        />
      )}
      {step === "start" && (
        <StartStep
          inputs={study.status === "ready" ? study.inputs : []}
          workspaceId={workspace.id}
          uid={user?.uid ?? ""}
          deps={deps}
          answers={answers}
          count={questions.length}
          ungraded={ungraded}
          skippedAll={isSkippedAll(questions.length, known, skipped, ungraded)}
          onToday={async () => {
            const pending = new Map<string, Promise<void>>();
            for (const answer of answers) {
              const key = stateDocId(workspace.id, answer.packId);
              const previous = pending.get(key) ?? Promise.resolve();
              pending.set(
                key,
                previous.then(async () => {
                  const state = await loadStudyState(key, deps);
                  await recordStudyEvent(
                    {
                      packId: key,
                      conceptId: answer.conceptId,
                      type: "answered",
                      questionId: answer.questionId,
                      outcome: answer.outcome,
                      confidence: answer.outcome === "correct" ? 1 : 0,
                      ...(answer.ranOn ? { ranOn: answer.ranOn } : {}),
                    },
                    state,
                    { deps },
                  );
                }),
              );
            }
            await Promise.all(pending.values());
            go("today");
          }}
          onRetake={() => {
            if (user?.uid) clearHeldWritten(sessionStorage, user.uid, workspace.id);
            setKnown(0);
            setSkipped(0);
            setUngraded(0);
            setAnswers([]);
            setRound((value) => value + 1);
            go("quick-check");
          }}
        />
      )}
    </Page>
  );
}

function seenDeviceStep(workspaceId: string): boolean {
  try {
    return sessionStorage.getItem(deviceStepSeenKey(workspaceId)) === "1";
  } catch {
    return false;
  }
}

function markDeviceStepSeen(workspaceId: string): void {
  try {
    sessionStorage.setItem(deviceStepSeenKey(workspaceId), "1");
  } catch {
    // Storage can be blocked. The step still continues.
  }
}

function DeviceStep({ onNext, workspaceId }: { onNext(): void; workspaceId: string }) {
  const runtime = useRuntime();
  const view = deviceView(runtime);
  const onNextRef = useRef(onNext);
  onNextRef.current = onNext;
  // Skip only the first visit in this tab once the model is already ready. Checking can still become ready.
  // The flag is set on that skip, and when the learner continues, so Back does not bounce.
  const [leaving, setLeaving] = useState(() => shouldSkipDeviceStep(runtime.device, seenDeviceStep(workspaceId)));

  useEffect(() => {
    if (!shouldSkipDeviceStep(runtime.device, seenDeviceStep(workspaceId))) return;
    markDeviceStepSeen(workspaceId);
    setLeaving(true);
    onNextRef.current();
  }, [runtime.device, workspaceId]);

  function continueOn() {
    markDeviceStepSeen(workspaceId);
    onNext();
  }

  if (leaving) return null;

  return (
    <>
      <PageHead title="Get this device ready" sub="Hints, explanations and grading can run on this device, so they keep working offline. It's a one-time download of a few gigabytes." />
      <ModelStatus
        onNotNow={continueOn}
        onStart={() => {
          markDeviceStepSeen(workspaceId);
          void prepareDevice();
          onNext();
        }}
      />
      {isPhoneDevice && (
        <Button onClick={continueOn} className="pointer-coarse:h-11">
          Continue
        </Button>
      )}
      {showDesktopNotNow(isPhoneDevice, view) && (
        <Button variant="ghost" onClick={continueOn} className="pointer-coarse:h-11">
          Not now
        </Button>
      )}
    </>
  );
}

function GoalStep({ draft, onDraft, uid, workspaceId, packsStatus, onBack, onNext }: { draft: GoalDraft; onDraft(next: GoalDraft): void; uid: string; workspaceId: string; packsStatus: PacksStatus; onBack(): void; onNext(): void }) {
  const [dateError, setDateError] = useState(false);
  const dateRef = useRef<HTMLInputElement>(null);
  const { habit, label, date, minutes } = draft;

  function save() {
    if (packsStatus !== "ready") return;
    if (!habit && !date) {
      setDateError(true);
      dateRef.current?.focus();
      return;
    }
    const text = habit ? label.trim() : [label.trim(), date].filter(Boolean).join(" · ");
    if (uid) writeGoal(uid, { label: text, minutes }, workspaceId);
    onNext();
  }

  return (
    <>
      <PageHead title="What are you working towards?" sub="We'll use this to plan each day. You can change it any time in Planner." />
      <fieldset className="space-y-2">
        <legend className="text-body font-medium">My goal</legend>
        <label className="flex items-start gap-2 pointer-coarse:min-h-11">
          <input type="radio" name="goal" checked={!habit} onChange={() => onDraft({ ...draft, habit: false })} />
          <span>An exam on a date</span>
        </label>
        <label className="flex items-start gap-2 pointer-coarse:min-h-11">
          <input type="radio" name="goal" checked={habit} onChange={() => onDraft({ ...draft, habit: true })} />
          <span>A steady weekly habit</span>
        </label>
      </fieldset>
      <label className="block space-y-1">
        <span className="text-caption text-muted-foreground">{habit ? "What are you keeping up with?" : "Exam"}</span>
        <Input value={label} onChange={(event) => onDraft({ ...draft, label: event.target.value })} maxLength={80} />
      </label>
      {!habit && (
        <label className="block space-y-1">
          <span className="text-caption text-muted-foreground">Exam date</span>
          <Input
            ref={dateRef}
            type="date"
            value={date}
            aria-invalid={dateError || undefined}
            aria-describedby={dateError ? "goal-date-error" : undefined}
            onChange={(event) => {
              onDraft({ ...draft, date: event.target.value });
              if (event.target.value) setDateError(false);
            }}
          />
          {dateError && (
            <p id="goal-date-error" className="text-caption text-destructive">
              Choose the date of your exam.
            </p>
          )}
        </label>
      )}
      <label className="block space-y-1">
        <span className="text-caption text-muted-foreground">Time on a normal day</span>
        <select className="h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11" value={minutes} onChange={(event) => onDraft({ ...draft, minutes: Number(event.target.value) })}>
          {GOAL_MINUTES.map((value) => (
            <option key={value} value={value}>
              {value} minutes
            </option>
          ))}
        </select>
      </label>
      {packsStatus === "loading" && <p role="status">Opening your packs…</p>}
      {packsStatus === "error" && <p role="alert">Your packs couldn't be opened, so the quick questions can't start yet.</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={onBack} className="pointer-coarse:h-11">
          Back
        </Button>
        <Button onClick={save} disabled={packsStatus !== "ready"} className="pointer-coarse:h-11">
          Continue
        </Button>
      </div>
    </>
  );
}

function CheckStep({ questions, onAnswer, onNext }: { questions: ReturnType<typeof quickCheck>; onAnswer(result: QuickCheckResult, item: ReturnType<typeof quickCheck>[number], ranOn?: "device" | "cloud", held?: { text: string; jobId?: string }): void; onNext(): void }) {
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [grading, setGrading] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const question = questions[index];
  useEffect(() => {
    setText("");
    setChoice(null);
    setNote(null);
  }, [index]);
  if (!question) {
    return (
      <>
        <PageHead title="A few quick questions" sub="There are no multiple-choice questions in your packs yet." />
        <Button onClick={onNext} className="pointer-coarse:h-11">
          Continue
        </Button>
      </>
    );
  }
  const letters = "ABCDEFGH";
  function advance(result: QuickCheckResult, ranOn?: "device" | "cloud", jobId?: string) {
    if (!question) return;
    const held = heldFromResult(result, text, jobId);
    onAnswer(result, question, ranOn, held ?? undefined);
    setChoice(null);
    setText("");
    if (index + 1 >= questions.length) onNext();
    else setIndex((value) => value + 1);
  }
  async function submitWritten() {
    if (!question || question.kind !== "written" || grading) return;
    const kernel = getKernel();
    const before = writtenSubmitAction({ text, hasKernel: kernel !== null, grade: null });
    if (before === "ignore") return;
    if (before === "ungraded" || !kernel) {
      advance("ungraded");
      return;
    }
    setGrading(true);
    const decision = kernel.plan(gradeTask(question.question, text.trim(), { language: question.language }));
    const planned = decision.action === "run" && (decision.target === "device" || decision.target === "cloud") ? decision.target : "other";
    setNote(gradingStatusLine(planned));
    try {
      const result = await gradeAnswer(kernel, question.question, text.trim(), { language: question.language });
      if (result.status === "queued") {
        advance("ungraded", undefined, result.jobId);
        return;
      }
      const after = writtenSubmitAction({ text, hasKernel: true, grade: result.status === "done" ? "done" : "failed" });
      if (after === "grade" && result.status === "done") {
        const outcome = result.grade.outcome;
        const where = result.trace.target === "device" || result.trace.target === "cloud" ? result.trace.target : undefined;
        advance(outcome === "correct" ? "correct" : outcome === "partial" ? "partial" : "wrong", where);
      } else advance("ungraded");
    } catch {
      setNote("Written answers will be checked when you're back online.");
      advance("ungraded");
    } finally {
      setGrading(false);
    }
  }
  return (
    <>
      <PageHead title="A few quick questions" sub={`${questions.length} ${questions.length === 1 ? "question" : "questions"} to find your starting point. It isn't a test, and skipping is fine.`} />
      <p className="text-caption font-medium text-muted-foreground">Question {index + 1} of {questions.length}</p>
      <p className="text-caption text-muted-foreground">{question.conceptTitle}</p>
      {question.kind === "written" ? (
        <label className="block space-y-2">
          <span className="text-body font-medium">{question.stem}</span>
          <textarea value={text} onChange={(event) => setText(event.target.value)} rows={4} className="w-full rounded-md border bg-transparent px-3 py-2 text-body pointer-coarse:min-h-11" />
        </label>
      ) : (
        <fieldset
          className="space-y-2"
          onKeyDown={(event) => {
            const letter = event.key.toLowerCase();
            const optionIndex = "abcdefgh".indexOf(letter);
            const option = optionIndex >= 0 ? question.options[optionIndex] : undefined;
            if (!option) return;
            event.preventDefault();
            setChoice(option);
          }}
        >
          <legend className="text-body font-medium">{question.stem}</legend>
          {question.options.map((option, optionIndex) => (
            <label key={option} className="flex items-start gap-2 rounded-md border bg-card p-3 pointer-coarse:min-h-11">
              <input type="radio" name="check" checked={choice === option} onChange={() => setChoice(option)} />
              <span>
                {letters[optionIndex]}. {option}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {note && <p role="status">{note}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={() => advance("skip")} disabled={grading} className="pointer-coarse:h-11">
          I don't know yet
        </Button>
        <Button
          disabled={grading || (question.kind === "written" ? text.trim() === "" : choice === null)}
          onClick={() => (question.kind === "written" ? void submitWritten() : advance(choice === question.answer ? "correct" : "wrong"))}
          className="pointer-coarse:h-11"
        >
          {index + 1 >= questions.length ? "See my starting point" : "Next"}
        </Button>
      </div>
    </>
  );
}

function StartStep({
  inputs,
  workspaceId,
  uid,
  deps,
  answers,
  count,
  ungraded,
  skippedAll,
  onToday,
  onRetake,
}: {
  inputs: TodayInput[];
  workspaceId: string;
  uid: string;
  deps: ReturnType<typeof useStudyDeps>;
  answers: PendingAnswer[];
  count: number;
  ungraded: number;
  skippedAll: boolean;
  onToday(): void | Promise<void>;
  onRetake(): void;
}) {
  const minutes = uid ? readGoal(uid, workspaceId).minutes : 25;
  const [saving, setSaving] = useState(false);
  const gradedOn = answers.some((answer) => answer.ranOn === "cloud") ? "cloud" : answers.some((answer) => answer.ranOn === "device") ? "device" : null;
  const [rows, setRows] = useState<{ title: string; concepts: { id: string; title: string; level: 0 | 1 | 2 | 3 | 4 }[] }[]>([]);
  useEffect(() => {
    let live = true;
    void Promise.all(
      inputs.map(async (input) => {
        const key = stateDocId(workspaceId, input.pack.id);
        let state = await loadStudyState(key, deps);
        answers.forEach((answer, index) => {
          if (answer.packId !== input.pack.id) return;
          const event: StudyEvent = {
            v: 1,
            id: `preview-${index}-${answer.questionId}`,
            ts: Date.now() + index,
            deviceId: "preview",
            packId: key,
            conceptId: answer.conceptId,
            questionId: answer.questionId,
            type: "answered",
            outcome: answer.outcome,
            confidence: answer.outcome === "correct" ? 1 : 0,
          };
          try {
            state = applyEvent(state, event);
          } catch {
            // A clock behind the log cannot preview this answer. The saved round is written when studying starts.
          }
        });
        return {
          title: input.pack.title,
          concepts: conceptRows(input.pack, state, Date.now()).map((row) => ({ id: row.concept.id, title: row.concept.title, level: row.mastery.level })),
        };
      }),
    ).then((loaded) => {
      if (live) setRows(loaded);
    });
    return () => {
      live = false;
    };
  }, [inputs, workspaceId, deps, answers]);
  return (
    <>
      <PageHead
        title="Here's where you're starting"
        sub={startStepLead({ count, skippedAll, gradedOn, ungraded })}
      />
      {rows.map((pack) => (
        <Card key={pack.title}>
          <CardContent className="space-y-2 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-title-s font-semibold">{pack.title}</h2>
              {gradedOn && <RunBadge target={gradedOn} />}
            </div>
            <ul className="space-y-2">
              {pack.concepts.map((concept) => (
                <li key={concept.id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 break-words text-body">{concept.title}</span>
                  <MasteryMeter level={concept.level} of={concept.title} compact />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
      <Card>
        <CardContent className="space-y-1 p-4">
          <h2 className="font-display text-title-s font-semibold">Your first week</h2>
          <p className="text-body text-muted-foreground">About {minutes} minutes a day. Today builds the first plan from these concepts.</p>
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-2">
        {count > 0 && (
          <Button variant="ghost" onClick={onRetake} className="pointer-coarse:h-11">
            Retake the quick questions
          </Button>
        )}
        <Button
          disabled={saving}
          onClick={() => {
            if (saving) return;
            setSaving(true);
            void Promise.resolve(onToday()).finally(() => setSaving(false));
          }}
          className="pointer-coarse:h-11"
        >
          Start studying
        </Button>
      </div>
      {count === 0 && (
        <p className="text-body text-muted-foreground">
          Add a pack from the <Link to="../library" className="underline">Library</Link> and the next plan will use it.
        </p>
      )}
    </>
  );
}
