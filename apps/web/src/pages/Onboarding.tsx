import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { useAuth } from "@/auth/AuthProvider";
import { prepareDevice } from "@/ai/runtime";
import { ModelStatus } from "@/components/ai/ModelStatus";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { announce } from "@/lib/live";
import { isPhoneDevice } from "@/lib/platform";
import { useTitle } from "@/lib/useTitle";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { MasteryMeter } from "@/components/study/MasteryMeter";
import { Card, CardContent } from "@/components/ui/card";
import { GOAL_MINUTES, readGoal, writeGoal } from "@/study/goal";
import { conceptRows } from "@/study/overview";
import type { TodayInput } from "@/study/today";
import { isOnboardingStep, quickCheck, type OnboardingStep } from "@/study/onboarding";
import { stateDocId } from "@learning-os/schema";
import { loadStudyState, recordStudyEvent } from "@/study/learner";
import { useStudyDeps } from "@/study/useStudyDeps";
import { useWorkspaceStudy } from "@/study/useWorkspaceStudy";
import { Page, PageHead } from "./Page";

const STEP_INDEX: Record<OnboardingStep, number> = { device: 1, goal: 2, "quick-check": 3, start: 4 };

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
  const questions = useMemo(() => quickCheck(packs), [study]);
  const [known, setKnown] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [round, setRound] = useState(0);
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
      {step === "device" && <DeviceStep onNext={() => go("goal")} />}
      {step === "goal" && <GoalStep uid={user?.uid ?? ""} onBack={() => go("device")} onNext={() => go(questions.length > 0 ? "quick-check" : "start")} />}
      {step === "quick-check" && (
        <CheckStep
          key={round}
          questions={questions}
          workspaceId={workspace.id}
          deps={deps}
          onAnswer={(result) => {
            if (result === "correct") setKnown((count) => count + 1);
            if (result === "skip") setSkipped((count) => count + 1);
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
          count={questions.length}
          skippedAll={questions.length > 0 && skipped === questions.length && known === 0}
          onToday={() => go("today")}
          onRetake={() => {
            setKnown(0);
            setSkipped(0);
            setRound((value) => value + 1);
            go("quick-check");
          }}
        />
      )}
    </Page>
  );
}

function DeviceStep({ onNext }: { onNext(): void }) {
  return (
    <>
      <PageHead title="Get this device ready" sub="Hints, explanations and grading can run on this device, so they keep working offline. It's a one-time download of a few gigabytes." />
      <ModelStatus
        onNotNow={onNext}
        onStart={() => {
          void prepareDevice();
          onNext();
        }}
      />
      {isPhoneDevice && (
        <Button onClick={onNext} className="pointer-coarse:h-11">
          Continue
        </Button>
      )}
      {!isPhoneDevice && (
        <Button variant="ghost" onClick={onNext} className="pointer-coarse:h-11">
          Continue
        </Button>
      )}
    </>
  );
}

function GoalStep({ uid, onBack, onNext }: { uid: string; onBack(): void; onNext(): void }) {
  const [habit, setHabit] = useState(false);
  const [label, setLabel] = useState("");
  const [date, setDate] = useState("");
  const [dateError, setDateError] = useState(false);
  const [minutes, setMinutes] = useState<number>(30);
  const dateRef = useRef<HTMLInputElement>(null);

  function save() {
    if (!habit && !date) {
      setDateError(true);
      dateRef.current?.focus();
      return;
    }
    const text = habit ? label.trim() : [label.trim(), date].filter(Boolean).join(" · ");
    if (uid) writeGoal(uid, { label: text, minutes });
    onNext();
  }

  return (
    <>
      <PageHead title="What are you working towards?" sub="We'll use this to plan each day. You can change it any time in Planner." />
      <fieldset className="space-y-2">
        <legend className="text-body font-medium">My goal</legend>
        <label className="flex items-start gap-2 pointer-coarse:min-h-11">
          <input type="radio" name="goal" checked={!habit} onChange={() => setHabit(false)} />
          <span>An exam on a date</span>
        </label>
        <label className="flex items-start gap-2 pointer-coarse:min-h-11">
          <input type="radio" name="goal" checked={habit} onChange={() => setHabit(true)} />
          <span>A steady weekly habit</span>
        </label>
      </fieldset>
      <label className="block space-y-1">
        <span className="text-caption text-muted-foreground">{habit ? "What are you keeping up with?" : "Exam"}</span>
        <Input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={80} />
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
              setDate(event.target.value);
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
        <select className="h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11" value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
          {GOAL_MINUTES.map((value) => (
            <option key={value} value={value}>
              {value} minutes
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={onBack} className="pointer-coarse:h-11">
          Back
        </Button>
        <Button onClick={save} className="pointer-coarse:h-11">
          Continue
        </Button>
      </div>
    </>
  );
}

function CheckStep({ questions, workspaceId, deps, onAnswer, onNext }: { questions: ReturnType<typeof quickCheck>; workspaceId: string; deps: ReturnType<typeof useStudyDeps>; onAnswer(result: "correct" | "wrong" | "skip"): void; onNext(): void }) {
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<string | null>(null);
  const chain = useRef(Promise.resolve());
  const question = questions[index];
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
  function advance(result: "correct" | "wrong" | "skip") {
    if (!question) return;
    // A skip is not an answer. Writing it as incorrect would leave "Not started" and create a card.
    if (result !== "skip") {
      const packId = question.packId;
      const conceptId = question.conceptId;
      const questionId = question.questionId;
      const outcome = result === "correct" ? "correct" : "incorrect";
      chain.current = chain.current
        .then(async () => {
          const key = stateDocId(workspaceId, packId);
          const state = await loadStudyState(key, deps);
          await recordStudyEvent(
            { packId: key, conceptId, type: "answered", questionId, outcome, confidence: result === "correct" ? 1 : 0 },
            state,
            { deps },
          );
        })
        .then(
          () => undefined,
          () => undefined,
        );
    }
    onAnswer(result);
    setChoice(null);
    if (index + 1 >= questions.length) void chain.current.then(() => onNext());
    else setIndex((value) => value + 1);
  }
  return (
    <>
      <PageHead title="A few quick questions" sub={`${index + 1} of ${questions.length}. It isn't a test, and skipping is fine. ${question.conceptTitle}.`} />
      <fieldset className="space-y-2">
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
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={() => advance("skip")} className="pointer-coarse:h-11">
          I don't know yet
        </Button>
        <Button disabled={choice === null} onClick={() => advance(choice === question.answer ? "correct" : "wrong")} className="pointer-coarse:h-11">
          {index + 1 >= questions.length ? "See where you're starting" : "Next"}
        </Button>
      </div>
      <p className="sr-only">Question {index + 1}</p>
    </>
  );
}

function StartStep({
  inputs,
  workspaceId,
  uid,
  deps,
  count,
  skippedAll,
  onToday,
  onRetake,
}: {
  inputs: TodayInput[];
  workspaceId: string;
  uid: string;
  deps: ReturnType<typeof useStudyDeps>;
  count: number;
  skippedAll: boolean;
  onToday(): void;
  onRetake(): void;
}) {
  const minutes = uid ? readGoal(uid).minutes : 25;
  const [rows, setRows] = useState<{ title: string; concepts: { id: string; title: string; level: 0 | 1 | 2 | 3 | 4 }[] }[]>([]);
  useEffect(() => {
    let live = true;
    void Promise.all(
      inputs.map(async (input) => {
        const state = await loadStudyState(stateDocId(workspaceId, input.pack.id), deps);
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
  }, [inputs, workspaceId, deps]);
  return (
    <>
      <PageHead
        title="Here's where you're starting"
        sub={
          count === 0
            ? "You have no multiple-choice questions yet, so everything starts at the beginning."
            : skippedAll
              ? "You skipped the quick questions, so everything starts at the beginning."
              : `From your ${count} quick questions. Multiple choice is checked on this device, with no model call. This is a starting point, not a score.`
        }
      />
      {rows.map((pack) => (
        <Card key={pack.title}>
          <CardContent className="space-y-2 p-4">
            <h2 className="font-display text-title-s font-semibold">{pack.title}</h2>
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
        <Button onClick={onToday} className="pointer-coarse:h-11">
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
