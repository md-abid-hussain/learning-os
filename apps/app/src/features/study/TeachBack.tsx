import { KernelError, StructuredOutputError, type StayReason, type Trace } from "@learning-os/kernel";
import { LEVEL_NAMES, masteryOf } from "@learning-os/learner-model";
import { ArrowLeft, ChevronRight, CircleCheck, CircleX, Cloud, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Segmented } from "@/components/ui/segmented";
import { ResultChip } from "@/features/route";
import { MicButton } from "@/features/voice/MicButton";
import { insertDictated, vocabularyOf } from "@/features/voice/lib/dictation";
import { announce } from "@/kernel/live";
import { cancelQueued, getKernel, onQueuedJobDone, trackedKernel, useRuntime } from "@/kernel/runtime";
import { useStartSwitches } from "@/kernel/startSwitches";
import { storage } from "@/kernel/storage";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { autoCloudCheck } from "./lib/cloudCheckSetting";
import { learnPath } from "./lib/paths";
import { forgetQueuedCheck, queuedCheck, queuedCheckKey, rememberQueuedCheck, subscribeQueuedChecks } from "./lib/queuedChecks";
import { checkExplanation, keyPointsOf, MIN_EXPLANATION_WORDS, teachBackTask, tooShort, VIA_LABEL, warmTeachBack, type TeachBackResult, type Via } from "./lib/teachback";
import { usePack } from "./PackLayout";
import { personalKey } from "@/data/device";
import { InkAnswer } from "./ui/InkAnswer";
import { MasteryMeter } from "./ui/MasteryMeter";

const MODES = [
  { value: "type", label: "Type" },
  { value: "write", label: "Write" },
  { value: "speak", label: "Speak" },
] as const;
type Mode = (typeof MODES)[number]["value"];

type Stage =
  | { name: "answering" }
  | { name: "checking"; target: "device" | "cloud"; retrying?: boolean; cloudFailed?: boolean }
  | { name: "checked"; result: TeachBackResult; trace: Trace; escalated: boolean; cloudAsk: "idle" | "checking" | "unavailable" }
  | { name: "queued"; jobId: string; explanation: string }
  | { name: "unavailable"; why: "allowance" | "device-only" | "offline" }
  | { name: "failed"; unreadable?: boolean };

const draftKey = (packId: string, conceptId: string) => personalKey("learningOs.teachback.v2", packId, conceptId);
const inkKey = (packId: string, conceptId: string) => personalKey("learningOs.ink.v2", "teachback", packId, conceptId);

const STAY_TO_UNAVAILABLE: Record<StayReason, "allowance" | "device-only" | "offline"> = {
  offline: "offline",
  "device-only": "device-only",
  "cloud-limit": "allowance",
  "not-for-this-kind": "device-only",
  "not-on-device": "device-only",
};

/** How long a waiting check may be missing from the queue before it is let go (see the effect that uses it). */
const STALE_QUEUE_MS = 3000;

/** True once `on` has held for `ms`. */
function useAfter(on: boolean, ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!on) return;
    const timer = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return late;
}

const card = "rounded-[12px] border border-line px-4 py-3";

/**
 * Teach-back: the learner explains a concept in their own words (typed, spoken, or written by hand and read back), and the
 * Kernel compares it with the pack's key points. It judges coverage only, nudges instead of giving the answer, asks one
 * follow-up, and records one study event so mastery moves only when the learner model records it.
 */
export function Component() {
  const { conceptId = "" } = useParams();
  const { pack } = usePack();
  // Everything below (the draft, the stage, the check in flight, the recorded outcome) belongs to one concept of one pack, so
  // moving to another concept starts it afresh instead of carrying the last one's explanation and result across.
  return <TeachBackScreen key={`${pack.id}.${conceptId}`} conceptId={conceptId} />;
}

function TeachBackScreen({ conceptId }: { conceptId: string }) {
  const { pack, base, state, record } = usePack();
  const { online } = useRuntime();
  const concept = pack.concepts.find((c) => c.id === conceptId);
  useTitle(concept ? `Teach it back: ${concept.title} · ${pack.title}` : pack.title);

  const packId = pack.id;
  const queuedKey = queuedCheckKey(pack.id, conceptId);
  const keyPoints = useMemo(() => (concept ? keyPointsOf(concept) : []), [concept]);
  const vocabulary = useMemo(() => vocabularyOf(pack.concepts.map((c) => c.title)), [pack.concepts]);

  const [stage, setStage] = useState<Stage>({ name: "answering" });
  const [mode, setMode] = useState<Mode>("type");
  const [text, setText] = useState(() => storage.get(draftKey(packId, conceptId)) ?? "");
  const [via, setVia] = useState<Via>("typed");
  const [question, setQuestion] = useState<"open" | "answering" | "skipped">("open");
  const abort = useRef<AbortController | null>(null);
  // The time spent is counted from the first thing the learner puts in (a key, a spoken phrase, a handwritten line), not from opening the page.
  const started = useRef<number | null>(null);
  const touch = () => void (started.current ??= Date.now());
  const recorded = useRef<{ outcome: TeachBackResult["outcome"] } | null>(null);
  const levelBefore = useRef<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => abort.current?.abort(), []);

  // The explanation is kept on this device as it is written, so offline, a failure or a reload never loses it.
  useEffect(() => {
    if (text) storage.set(draftKey(packId, conceptId), text);
    else storage.remove(draftKey(packId, conceptId));
  }, [text, packId, conceptId]);

  const taskFor = useCallback(
    (explanation: string, cloud = false) => teachBackTask({ conceptTitle: concept?.title ?? "", summary: concept?.summary ?? "", keyPoints, explanation, language: pack.language, ...(cloud ? { cloud: true } : {}) }),
    [concept, keyPoints, pack.language],
  );
  const runtime = useRuntime();
  const starts = useStartSwitches(); // a switch changed while this is open changes where "Check" will run
  // While the learner writes, load the model session the check will use, so the first check is not a cold start.
  useEffect(() => {
    const kernel = getKernel();
    if (kernel && runtime.device === "ready") void warmTeachBack(kernel);
  }, [runtime.device]);
  // Where "Check" would run right now, for the line beside the button.
  const planned = useMemo(() => {
    const decision = getKernel()?.plan(taskFor("x"));
    if (decision?.action === "run" && decision.target === "cloud") return decision.reason === "device-too-slow" ? "cloud-slow" : decision.reason === "set-to-cloud" ? "cloud-chosen" : "cloud";
    return !decision ? "cloud" : decision.action === "run" ? decision.target : decision.action === "queue" ? "queued" : "blocked";
  }, [taskFor, runtime.online, runtime.device, runtime.routePref, starts]); // eslint-disable-line react-hooks/exhaustive-deps

  const finishWith = useCallback(
    (result: TeachBackResult, trace: Trace, escalated: boolean) => {
      if (!concept) return;
      setStage({ name: "checked", result, trace, escalated, cloudAsk: "idle" });
      setQuestion("open");
      // One study event per submitted explanation. A cloud re-check of the same explanation changes what is shown, not what was recorded.
      if (!recorded.current) {
        levelBefore.current = masteryOf(concept.id, state.concepts[concept.id], Date.now()).level;
        recorded.current = { outcome: result.outcome };
        void record({ conceptId: concept.id, type: "answered", outcome: result.outcome, confidence: result.confidence, ranOn: trace.target, durationMs: started.current === null ? 0 : Date.now() - started.current });
      }
      announce(result.allCovered ? `You covered all ${result.total} key points.` : `${result.covered} of ${result.total} key points covered.`);
      setTimeout(() => headingRef.current?.focus(), 0);
    },
    [concept, record, state.concepts],
  );

  const check = async (explanation: string, how: Via) => {
    const kernel = trackedKernel();
    if (!kernel || !concept || !explanation.trim() || tooShort(explanation)) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setVia(how);
    recorded.current = null;
    const plannedNow = kernel.plan(taskFor(explanation));
    setStage({ name: "checking", target: plannedNow.action === "run" ? plannedNow.target : "cloud" });
    announce("Checking your explanation.");
    try {
      const outcome = await checkExplanation(kernel, { conceptTitle: concept.title, summary: concept.summary, keyPoints, explanation, language: pack.language, signal: controller.signal, onWait: (wait) => !controller.signal.aborted && setStage((s) => (s.name === "checking" ? { ...s, ...(wait?.reason === "fallback" ? { target: "device" as const, cloudFailed: true } : {}) } : s)) }, { autoEscalate: autoCloudCheck.get(), onRetry: () => !controller.signal.aborted && setStage((s) => (s.name === "checking" ? { ...s, retrying: true } : s)) });
      if (controller.signal.aborted) return;
      if (outcome.status === "queued") {
        rememberQueuedCheck(queuedKey, { jobId: outcome.jobId, explanation, keyPoints, language: pack.language });
        return setStage({ name: "queued", jobId: outcome.jobId, explanation });
      }
      if (outcome.status === "stayed") return setStage({ name: "unavailable", why: STAY_TO_UNAVAILABLE[outcome.why] });
      finishWith(outcome.result, outcome.trace, outcome.escalated);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof KernelError) setStage({ name: "unavailable", why: error.code === "OFFLINE" ? "offline" : error.code === "CLOUD_LIMIT_REACHED" ? "allowance" : "device-only" });
      else setStage({ name: "failed", ...(error instanceof StructuredOutputError ? { unreadable: true } : {}) });
    }
  };

  const askCloud = async () => {
    const kernel = trackedKernel();
    if (!kernel || !concept || stage.name !== "checked") return;
    const before = stage;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setStage({ ...before, cloudAsk: "checking" });
    try {
      const outcome = await checkExplanation(kernel, { conceptTitle: concept.title, summary: concept.summary, keyPoints, explanation: text, language: pack.language, cloud: true, signal: controller.signal });
      // Editing while the cloud was asked drops its reply: it belongs to the old explanation.
      if (controller.signal.aborted) return;
      if (outcome.status === "done") return finishWith(outcome.result, outcome.trace, true);
      setStage({ ...before, cloudAsk: "unavailable" });
    } catch {
      if (!controller.signal.aborted) setStage({ ...before, cloudAsk: "unavailable" });
    }
  };

  // A check that waited in the queue (offline, no local model) is kept outside this screen: when the connection is back it
  // finishes there, and this screen picks the result up now or whenever the learner returns to it.
  const waiting = useSyncExternalStore(subscribeQueuedChecks, () => queuedCheck(queuedKey), () => undefined);
  useEffect(() => {
    if (!waiting || stage.name === "checking" || stage.name === "checked") return;
    if (waiting.result) {
      forgetQueuedCheck(queuedKey);
      setText(waiting.explanation);
      finishWith(waiting.result.value, waiting.result.trace, false);
    } else if (waiting.failed) {
      forgetQueuedCheck(queuedKey);
      setStage({ name: "failed" });
    } else if (stage.name === "answering") {
      setStage({ name: "queued", jobId: waiting.jobId, explanation: waiting.explanation });
    }
  }, [waiting, stage.name, finishWith, queuedKey]);

  // A waiting check whose task has left the Kernel's queue without a result (cancelled from the queue list, or dropped) is
  // waiting for nothing. A finished task leaves the queue a moment before its result arrives, so this looks again after a
  // few seconds and only then lets the entry go; the explanation stays in the box.
  const waitingJob = waiting && !waiting.result && !waiting.failed ? waiting.jobId : null;
  const inQueue = waitingJob !== null && runtime.queue.some((q) => q.id === waitingJob);
  useEffect(() => {
    if (waitingJob === null || inQueue) return;
    const timer = setTimeout(() => {
      const now = queuedCheck(queuedKey);
      if (now && now.jobId === waitingJob && !now.result && !now.failed) {
        forgetQueuedCheck(queuedKey);
        setStage((s) => (s.name === "queued" ? { name: "answering" } : s));
      }
    }, STALE_QUEUE_MS);
    return () => clearTimeout(timer);
  }, [waitingJob, inQueue, queuedKey]);

  if (!concept) {
    return (
      <div className="flex max-w-[720px] flex-col items-start gap-4">
        <h1 className="font-serif text-h2">That concept is not in this unit</h1>
        <Button asChild>
          <Link to={base}>Back to the unit</Link>
        </Button>
      </div>
    );
  }

  const back = learnPath(base, concept.id);
  const edit = () => {
    abort.current?.abort();
    setStage({ name: "answering" });
    setQuestion("open");
  };
  const level = masteryOf(concept.id, state.concepts[concept.id], Date.now()).level;
  const moved = levelBefore.current !== null && level > levelBefore.current;
  const busy = stage.name === "checking";
  // The first check on a device can spend a long time loading the model: say so once it has run for a while, instead of a bare wait.
  const slow = useAfter(busy, 8_000);
  const progress =
    stage.name !== "checking"
      ? ""
      : stage.cloudFailed
        ? "The cloud didn't answer. Checking on this device…"
        : stage.target === "cloud"
          ? "Asking the cloud…"
          : stage.retrying
            ? "The model was slow to load. Trying again on this device…"
            : slow
              ? "Still checking on this device. The first check loads the model, so it takes longer…"
              : "Comparing with the key points on this device…";
  // Spoken once per change through the shell's polite region; the text itself is not a live region that mounts and unmounts.
  useEffect(() => {
    if (progress) announce(progress);
  }, [progress]);

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5">
      <header className="flex flex-col gap-1.5">
        <Link to={back} className="inline-flex h-6 items-center gap-1.5 self-start whitespace-nowrap text-small text-ink-2 hover:text-ink">
          <ArrowLeft aria-hidden="true" strokeWidth={1.75} className="size-4" /> {concept.title}
        </Link>
        <h1 tabIndex={-1} className="text-h1 font-semibold tracking-[-0.02em] outline-none">
          Teach it back
        </h1>
        <p className="text-small text-ink-2">Explain {concept.title} to a friend who missed the lecture, in your own words. It is checked against the unit&apos;s key points, for ideas, not style.</p>
      </header>

      {stage.name === "answering" && (
        <section aria-label="Your explanation" className="flex flex-col gap-3">
          <Segmented
            size="sm"
            label="Answer with"
            options={MODES}
            value={mode}
            onChange={(value) => {
              if (value === "write") touch();
              setMode(value);
            }}
            className="self-start"
          />
          {mode === "write" ? (
            <InkAnswer
              storageKey={inkKey(packId, concept.id)}
              onTypeInstead={() => setMode("type")}
              onConfirmed={(answer) => {
                touch();
                setText(answer);
                // Too short to check: show it in the text box, where the line says how much more is needed.
                if (tooShort(answer)) return setMode("type");
                void check(answer, "written");
              }}
            />
          ) : (
            <div className="flex flex-col gap-2">
              <label htmlFor="teachback-text" className="text-small font-medium">
                Your explanation
              </label>
              <textarea
                id="teachback-text"
                rows={8}
                value={text}
                autoFocus
                onChange={(event) => {
                  touch();
                  setText(event.target.value);
                  setVia((now) => (now === "spoken" ? now : "typed"));
                }}
                className="w-full resize-y rounded-[10px] border border-line bg-paper px-3 py-2.5 text-body"
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" disabled={tooShort(text)} onClick={() => void check(text, via)}>
                  Check
                </Button>
                {(mode === "speak" || mode === "type") && (
                  <MicButton
                    label="Speak your explanation"
                    language={pack.language}
                    vocabulary={vocabulary}
                    onText={(spoken) => {
                      touch();
                      setText((previous) => insertDictated(previous, spoken));
                      setVia("spoken");
                    }}
                  />
                )}
                <p className="text-caption text-ink-2">
                  {text.trim() && tooShort(text) ? `Write at least ${MIN_EXPLANATION_WORDS} words to check it.` : planned === "device" ? "Checked on this device." : planned === "cloud" ? "Checked in the cloud: this device has no model ready." : planned === "cloud-slow" ? "Checked in the cloud: this device has been slow to answer." : planned === "cloud-chosen" ? "Checked in the cloud, as you chose." : planned === "queued" ? "You are offline. It is checked when you are back online." : "Not available here right now."}
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {busy && <p className="text-small text-ink-2">{progress}</p>}

      {stage.name === "queued" && (
        <section className={cn(card, "flex flex-col gap-2")} aria-live="polite">
          <p className="text-small">You are offline. This runs when you are back online. Your explanation is saved on this device.</p>
          <div className="flex flex-wrap items-center gap-3">
            <Chip tone="offline">Waiting for a connection</Chip>
            <Button type="button" size="sm" variant="ghost" onClick={() => void cancelQueued(stage.jobId).then(() => { forgetQueuedCheck(queuedKey); edit(); })}>
              Cancel and keep editing
            </Button>
          </div>
        </section>
      )}

      {stage.name === "unavailable" && (
        <section role="alert" className={cn(card, "flex flex-col gap-3")}>
          <p className="text-small">
            {stage.why === "allowance"
              ? "Today's cloud allowance is used up, so this cannot be checked yet."
              : stage.why === "offline"
                ? "You are offline and no model on this device is ready to check it."
                : "Device-only is on, and the model on this device is not ready."}{" "}
            Your explanation is saved.
          </p>
          <Button type="button" size="sm" variant="outline" className="self-start" onClick={edit}>
            Back to my explanation
          </Button>
        </section>
      )}

      {stage.name === "failed" && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-[12px] border border-line bg-warn-soft px-4 py-3 text-small">
          <TriangleAlert aria-hidden="true" className="size-4 text-warn" />
          <span className="min-w-0 flex-1">{stage.unreadable ? "The check came back in a form that could not be read, twice. Your explanation is saved. Trying again often works." : "That did not work. Your explanation is saved."}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void check(text, via)}>
            Try again
          </Button>
        </div>
      )}

      {stage.name === "checked" && (
        <>
          <section aria-labelledby="your-explanation" className="flex flex-col gap-2 rounded-[12px] border border-line px-4 pt-3.5 pb-2.5">
            <h2 id="your-explanation" className="text-h3 font-semibold">
              Your explanation
            </h2>
            <p className="whitespace-pre-wrap text-body leading-[22px]">{text}</p>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="text-caption text-ink-2">{VIA_LABEL[via]}</p>
              <Button type="button" variant="ghost" size="sm" onClick={edit} className="text-ink-2">
                Edit
              </Button>
            </div>
          </section>

          <section aria-labelledby="what-you-covered" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <h2 id="what-you-covered" ref={headingRef} tabIndex={-1} className="inline-flex items-center gap-2 text-h3 font-semibold outline-none">
                {stage.result.allCovered ? (
                  <>
                    <CircleCheck aria-hidden="true" strokeWidth={1.75} className="size-4 text-success" /> You covered all {stage.result.total} key points
                  </>
                ) : (
                  "What you covered"
                )}
              </h2>
              <ResultChip trace={stage.trace} />
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-ink-2">
              <MasteryMeter level={level} size="sm" className="w-auto" />
              <span className="whitespace-nowrap">
                {stage.result.covered} of {stage.result.total} key points covered
              </span>
              {moved && (
                <span className="text-ink">
                  {concept.title} moves up to {LEVEL_NAMES[level]}.
                </span>
              )}
            </div>

            <ul className="overflow-hidden rounded-[12px] border border-line">
              {stage.result.points.map((p) => (
                <li key={p.n} className="flex items-start gap-3 px-4 py-3 [&+&]:border-t [&+&]:border-line">
                  {p.status === "covered" ? (
                    <CircleCheck aria-hidden="true" strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-success" />
                  ) : (
                    <CircleX aria-hidden="true" strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-warn" />
                  )}
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <p className="text-body font-medium">{p.status === "covered" ? p.point : `Key point ${p.n}`}</p>
                    <p className="text-small leading-[19px]">
                      <span className={cn("font-semibold", p.status === "covered" ? "text-success" : "text-warn")}>{p.status === "covered" ? "Covered" : p.status === "wrong" ? "Not quite" : "Missed"}.</span> {p.status === "covered" && /^covered\.?$/i.test(p.reason) ? "" : p.reason}
                    </p>
                    {p.status !== "covered" && (
                      <details className="group mt-1">
                        <summary className="flex h-6 w-fit cursor-pointer list-none items-center gap-1 text-caption font-medium text-ink-2 [&::-webkit-details-marker]:hidden">
                          <ChevronRight aria-hidden="true" strokeWidth={1.75} className="size-3.5 group-open:rotate-90" />
                          Show this key point
                        </summary>
                        <p className="mt-1 ml-[18px] text-small leading-[19px]">{p.point}</p>
                      </details>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            {stage.result.lowConfidence && (
              <div className="flex flex-col gap-2 rounded-[12px] border border-line bg-warn-soft px-4 py-3 text-small">
                <p className="flex items-start gap-2">
                  <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
                  The {stage.trace.target === "device" ? "device" : "check"} was not sure about this one.
                  {stage.escalated ? " The cloud looked at it too." : ""}
                </p>
                {stage.trace.target === "device" && stage.cloudAsk !== "unavailable" && online && (
                  <Button type="button" size="sm" variant="outline" className="self-start" disabled={stage.cloudAsk === "checking"} onClick={() => void askCloud()}>
                    <Cloud aria-hidden="true" className="size-4" />
                    {stage.cloudAsk === "checking" ? "Asking the cloud…" : "Check with the cloud"}
                  </Button>
                )}
                {stage.cloudAsk === "unavailable" && <p className="text-caption text-ink-2">The cloud cannot check it here right now.</p>}
              </div>
            )}

            {question !== "skipped" && (
              <section aria-labelledby="one-question" className="flex flex-col gap-1.5 rounded-[12px] bg-surface-2 px-4 py-3.5">
                <h3 id="one-question" className="text-h3 font-semibold">
                  One question for you
                </h3>
                <p className="text-body leading-[21px]">{stage.result.followUp}</p>
                {question === "answering" && <p className="text-caption text-ink-2">Add your answer to your explanation, then check again.</p>}
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    onClick={() => {
                      setQuestion("answering");
                      edit();
                    }}
                  >
                    Answer it
                  </Button>
                  <Button type="button" variant="ghost" className="text-ink-2" onClick={() => setQuestion("skipped")}>
                    Skip
                  </Button>
                </div>
              </section>
            )}
          </section>
        </>
      )}

      <footer className="flex border-t border-line pt-3.5">
        <Button asChild variant="ghost" className="h-auto min-h-8 max-w-full whitespace-normal py-1 pl-1.5 text-left text-ink-2">
          <Link to={back}>
            <ArrowLeft aria-hidden="true" className="size-4" /> Back to {concept.title}
          </Link>
        </Button>
      </footer>
    </div>
  );
}
