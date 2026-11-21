import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, CircleCheck, CircleX, Cloud, TriangleAlert } from "lucide-react";
import { extractJson, KernelError, StructuredOutputError, type StayReason, type Trace } from "@learning-os/kernel";
import { LEVEL_NAMES, masteryOf } from "@learning-os/learner-model";
import { cancelQueued, getKernel, onQueuedJobDone, useRuntime } from "@/ai/runtime";
import { usePlannedRun } from "@/ai/usePlannedRun";
import { RunBadge } from "@/components/ai/RunBadge";
import { REASON_SHORT } from "@/components/ai/labels";
import { Banner } from "@/components/Banner";
import { DictationMic } from "@/components/study/DictationMic";
import { InkAnswer } from "@/components/study/InkAnswer";
import { MasteryMeter } from "@/components/study/MasteryMeter";
import { PackBar } from "@/components/study/PackNav";
import { Segmented } from "@/components/study/Segmented";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { announce } from "@/lib/live";
import { useViewport } from "@/lib/platform";
import { storage } from "@/lib/storage";
import { useTitle } from "@/lib/useTitle";
import { autoCloudCheck } from "@/study/cloudCheckSetting";
import { vocabularyOf } from "@/study/dictation";
import { learnPath } from "@/study/paths";
import { checkExplanation, keyPointsOf, parseQueuedCheck, teachBackTask, VIA_LABEL, type TeachBackResult, type Via } from "@/study/teachback";
import { Page } from "../Page";
import { usePack } from "./PackLayout";

const MODES = [
  { value: "type", label: "Type" },
  { value: "write", label: "Write" },
  { value: "speak", label: "Speak" },
] as const;
type Mode = (typeof MODES)[number]["value"];

type Stage =
  | { name: "prompt" }
  | { name: "answering" }
  | { name: "checking"; target: "device" | "cloud" }
  | { name: "checked"; result: TeachBackResult; trace: Trace; escalated: boolean; cloudAsk: "idle" | "checking" | "unavailable" }
  | { name: "queued"; jobId: string }
  | { name: "unavailable"; why: "allowance" | "device-only" | "offline" }
  | { name: "failed" };

const draftKey = (packId: string, conceptId: string) => `learningOs.teachback.v1.${packId}.${conceptId}`;
const inkKey = (packId: string, conceptId: string) => `learningOs.ink.v1.teachback.${packId}.${conceptId}`;

const STAY_TO_UNAVAILABLE: Record<StayReason, "allowance" | "device-only" | "offline"> = {
  offline: "offline",
  "device-only": "device-only",
  "cloud-limit": "allowance",
  "not-for-this-kind": "device-only",
  "not-on-device": "device-only",
};

/**
 * Teach-back (S5.4): the learner explains a concept in their own words (typed, spoken through dictation, or written by hand and
 * read back), and the device compares it with the pack's key points through the Kernel. It judges coverage only, nudges
 * instead of giving the answer, asks one follow-up, and records a study event so mastery moves only when the model records it.
 */
export function TeachBack() {
  const { conceptId = "" } = useParams();
  const { pack, base, state, record } = usePack();
  const { online } = useRuntime();
  const phone = useViewport() === "phone";
  const concept = pack.concepts.find((c) => c.id === conceptId);
  useTitle(concept ? `Teach it back: ${concept.title} · ${pack.title}` : pack.title);

  const packId = pack.id;
  const keyPoints = useMemo(() => (concept ? keyPointsOf(concept) : []), [concept]);
  const vocabulary = useMemo(() => vocabularyOf(pack.concepts.map((c) => c.title)), [pack.concepts]);

  const [stage, setStage] = useState<Stage>({ name: "prompt" });
  const [mode, setMode] = useState<Mode>("speak");
  const [text, setText] = useState(() => storage.get(draftKey(packId, conceptId)) ?? "");
  const [via, setVia] = useState<Via>("typed");
  const [question, setQuestion] = useState<"open" | "answering" | "skipped">("open");
  const abort = useRef<AbortController | null>(null);
  const started = useRef(Date.now());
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
    (explanation: string, cloud = false) =>
      teachBackTask({ conceptTitle: concept?.title ?? "", summary: concept?.summary ?? "", keyPoints, explanation, language: pack.language, ...(cloud ? { cloud: true } : {}) }),
    [concept, keyPoints, pack.language],
  );
  const planned = usePlannedRun(useMemo(() => taskFor("x"), [taskFor]));

  const finishWith = useCallback(
    (result: TeachBackResult, trace: Trace, escalated: boolean) => {
      if (!concept) return;
      setStage({ name: "checked", result, trace, escalated, cloudAsk: "idle" });
      setQuestion("open");
      // One study event per submitted explanation; a check by the cloud adds another only when it changes the outcome.
      if (!recorded.current || recorded.current.outcome !== result.outcome) {
        if (!recorded.current) levelBefore.current = masteryOf(concept.id, state.concepts[concept.id], Date.now()).level;
        recorded.current = { outcome: result.outcome };
        void record({ conceptId: concept.id, type: "answered", outcome: result.outcome, confidence: result.confidence, ranOn: trace.target, durationMs: Date.now() - started.current });
      }
      announce(result.allCovered ? `You covered all ${result.total} key points.` : `${result.covered} of ${result.total} key points covered.`);
      setTimeout(() => headingRef.current?.focus(), 0);
    },
    [concept, record, state.concepts],
  );

  const check = async (explanation: string, how: Via) => {
    const kernel = getKernel();
    if (!kernel || !concept || !explanation.trim()) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setVia(how);
    recorded.current = null;
    const plannedNow = kernel.plan(taskFor(explanation));
    setStage({ name: "checking", target: plannedNow.action === "run" ? plannedNow.target : "cloud" });
    announce("Checking your explanation.");
    try {
      const outcome = await checkExplanation(kernel, { conceptTitle: concept.title, summary: concept.summary, keyPoints, explanation, language: pack.language, signal: controller.signal }, { autoEscalate: autoCloudCheck.get() });
      if (controller.signal.aborted) return;
      if (outcome.status === "queued") return setStage({ name: "queued", jobId: outcome.jobId });
      if (outcome.status === "stayed") return setStage({ name: "unavailable", why: STAY_TO_UNAVAILABLE[outcome.why] });
      finishWith(outcome.result, outcome.trace, outcome.escalated);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof KernelError) {
        setStage({ name: "unavailable", why: error.code === "OFFLINE" ? "offline" : error.code === "CLOUD_LIMIT_REACHED" ? "allowance" : "device-only" });
      } else if (error instanceof StructuredOutputError) setStage({ name: "failed" });
      else setStage({ name: "failed" });
    }
  };

  const askCloud = async () => {
    const kernel = getKernel();
    if (!kernel || !concept || stage.name !== "checked") return;
    const before = stage;
    setStage({ ...before, cloudAsk: "checking" });
    try {
      const outcome = await checkExplanation(kernel, { conceptTitle: concept.title, summary: concept.summary, keyPoints, explanation: text, language: pack.language, cloud: true });
      if (outcome.status === "done") return finishWith(outcome.result, outcome.trace, true);
      setStage({ ...before, cloudAsk: "unavailable" });
    } catch {
      setStage({ ...before, cloudAsk: "unavailable" });
    }
  };

  // A check that waited in the queue (offline, no local model) finishes here when the connection is back.
  const queuedId = stage.name === "queued" ? stage.jobId : null;
  useEffect(() => {
    if (!queuedId) return;
    return onQueuedJobDone((job, done) => {
      if (job.id !== queuedId) return;
      const result = parseQueuedCheck(keyPoints, done.text, extractJson);
      if (result) finishWith(result, done.trace, false);
      else setStage({ name: "failed" });
    });
  }, [queuedId, keyPoints, finishWith]);

  if (!concept) {
    return (
      <Page width="reader">
        <h1 tabIndex={-1} className="font-display text-title-m font-semibold outline-none">
          We can't find that concept
        </h1>
        <Button asChild className="pointer-coarse:h-11">
          <Link to={base}>Back to the pack</Link>
        </Button>
      </Page>
    );
  }

  const back = learnPath(base, concept.id);
  const edit = () => {
    setStage({ name: "answering" });
    setQuestion("open");
  };
  const level = masteryOf(concept.id, state.concepts[concept.id], Date.now()).level;
  const moved = levelBefore.current !== null && level > levelBefore.current;

  return (
    <Page width="reader">
      {phone ? (
        <Link to={back} className="inline-flex min-h-11 items-center gap-1.5 text-body text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          <ArrowLeft aria-hidden className="size-4" />
          {concept.title}
        </Link>
      ) : (
        <PackBar />
      )}

      <header className="space-y-2">
        <p className="text-overline uppercase tracking-wide text-muted-foreground">Teach it back</p>
        <h1 tabIndex={-1} className="font-serif text-[24px] font-semibold leading-8 outline-none">
          Explain {concept.title} to a friend who missed the lecture
        </h1>
        <p className="text-body text-muted-foreground">Say it, write it or type it in your own words. Your device checks it against the pack's key points.</p>
      </header>

      {stage.name === "prompt" && (
        <section aria-label="How to answer" className="space-y-4 rounded-lg border bg-card p-4">
          <Segmented label="Answer with" value={mode} onValueChange={(next: Mode) => setMode(next)} options={MODES} />
          <Button
            type="button"
            onClick={() => {
              started.current = Date.now();
              setStage({ name: "answering" });
            }}
            className="pointer-coarse:h-11 max-[599px]:w-full"
          >
            Start
          </Button>
        </section>
      )}

      {stage.name === "answering" && (
        <section aria-label="Your explanation" className="space-y-3">
          {mode === "write" ? (
            <InkAnswer
              storageKey={inkKey(packId, concept.id)}
              onTypeInstead={() => setMode("type")}
              onConfirmed={(answer) => {
                setText(answer);
                void check(answer, "written");
              }}
            />
          ) : (
            <div className="space-y-2">
              <label htmlFor="teachback-text" className="text-body font-medium">
                Your explanation
              </label>
              <Textarea
                id="teachback-text"
                rows={8}
                value={text}
                autoFocus
                aria-describedby={mode === "speak" ? "teachback-status" : "teachback-status-hint"}
                onChange={(event) => {
                  setText(event.target.value);
                  setVia((now) => (now === "spoken" || now === "spoken-cloud" ? now : "typed"));
                }}
              />
              {mode === "speak" && (
                <DictationMic
                  fieldKey={`teachback.${packId}.${concept.id}`}
                  statusId="teachback-status"
                  vocabulary={vocabulary}
                  language={pack.language}
                  apply={(update) => setText(update)}
                  onDictated={({ cleanedOnDevice }) => setVia(cleanedOnDevice ? "spoken" : "spoken-cloud")}
                />
              )}
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" disabled={!text.trim()} onClick={() => void check(text, via)} className="pointer-coarse:h-11 max-[599px]:w-full">
                  Check my explanation
                </Button>
                <p id="teachback-status-hint" className="text-caption text-muted-foreground">
                  {planned === "device" ? "Checked on this device." : planned === "cloud" ? "Checked in the cloud: this device has no model ready." : planned === "queued" ? "You're offline. It will be checked when you're back online." : "Not available here right now."}
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {stage.name === "checking" && (
        <p role="status" aria-live="polite" className="text-body text-muted-foreground">
          {stage.target === "device" ? "Comparing with the pack's key points on this device…" : "Asking the cloud…"}
        </p>
      )}

      {stage.name === "queued" && (
        <section className="space-y-2 rounded-lg border bg-card p-4" aria-live="polite">
          <p className="text-body">You're offline. This will run when you're back online.</p>
          <div className="flex flex-wrap items-center gap-3">
            <RunBadge target="queued" />
            <Button type="button" size="sm" variant="ghost" onClick={() => void cancelQueued(stage.jobId).then(edit)} className="pointer-coarse:h-11">
              Cancel and keep editing
            </Button>
          </div>
          <p className="text-caption text-muted-foreground">Your explanation is saved on this device.</p>
        </section>
      )}

      {stage.name === "unavailable" && (
        <>
          <Banner
            tone="warning"
            title={stage.why === "allowance" ? "Teach-back checks are paused until next month" : stage.why === "offline" ? "You're offline" : "Teach-back can't be checked here"}
            text={
              stage.why === "allowance"
                ? "Your workspace has used this month's cloud allowance. Ask your teacher if you need it sooner."
                : stage.why === "offline"
                  ? "There's no model ready on this device to check it. Your explanation is saved; try again when you're back online."
                  : "Your workspace keeps this on the device, and the model on this device isn't ready. Your explanation is saved."
            }
          />
          <Button type="button" variant="outline" onClick={edit} className="pointer-coarse:h-11">
            Back to my explanation
          </Button>
        </>
      )}

      {stage.name === "failed" && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning-soft p-3 text-body">
          <TriangleAlert aria-hidden className="size-4 text-warning" />
          <span className="min-w-0 flex-1">That didn't work. Your explanation is saved. Try again.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void check(text, via)} className="pointer-coarse:h-11">
            Try again
          </Button>
        </div>
      )}

      {stage.name === "checked" && (
        <>
          <section aria-labelledby="your-explanation" className="space-y-2 rounded-lg border bg-card p-4">
            <h2 id="your-explanation" className="font-display text-title-s font-semibold">
              Your explanation
            </h2>
            <p className="whitespace-pre-wrap font-serif text-reader">{text}</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-caption text-muted-foreground">{VIA_LABEL[via]}</p>
              <Button type="button" variant="link" size="sm" onClick={edit} className="h-auto p-0 text-caption pointer-coarse:min-h-11">
                Edit
              </Button>
            </div>
          </section>

          <section aria-labelledby="what-you-covered" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {stage.result.allCovered ? (
                <h2 id="what-you-covered" ref={headingRef} tabIndex={-1} className="inline-flex items-center gap-2 font-display text-title-s font-semibold outline-none">
                  <CircleCheck aria-hidden className="size-5 text-success" />
                  You covered all {stage.result.total} key points
                </h2>
              ) : (
                <h2 id="what-you-covered" ref={headingRef} tabIndex={-1} className="font-display text-title-s font-semibold outline-none">
                  What you covered
                </h2>
              )}
              <RunBadge size="md" target={stage.trace.target} fellBack={stage.trace.fellBack} reason={REASON_SHORT[stage.trace.reason]} trace={stage.trace} />
            </div>

            {moved && (
              <p className="text-body">
                {concept.title} moves up to {LEVEL_NAMES[level]}.
              </p>
            )}
            <MasteryMeter level={level} of={concept.title} />

            <ul className="space-y-2">
              {stage.result.points.map((p) => (
                <li key={p.n} className="flex items-start gap-3 rounded-md border bg-card p-3">
                  {p.status === "covered" ? <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleX aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />}
                  <div className="min-w-0 space-y-1">
                    {p.status === "covered" ? <p className="font-medium">{p.point}</p> : <p className="font-medium">Key point {p.n}</p>}
                    <p className="text-body">
                      <span className="font-medium">{p.status === "covered" ? "Covered" : p.status === "wrong" ? "Not quite" : "Missed"}.</span> {p.status === "covered" && /^covered\.?$/i.test(p.reason) ? "" : p.reason}
                    </p>
                    {p.status !== "covered" && (
                      <details className="text-caption text-muted-foreground">
                        <summary className="cursor-pointer pointer-coarse:min-h-11">Show this key point</summary>
                        <p className="mt-1 text-body text-foreground">{p.point}</p>
                      </details>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            {stage.result.lowConfidence && (
              <div className="space-y-2 rounded-md border border-warning/40 bg-warning-soft p-3 text-body">
                <p className="flex items-start gap-2">
                  <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                  The {stage.trace.target === "device" ? "device" : "check"} wasn't sure about this one.
                  {stage.escalated ? " The cloud looked at it too." : ""}
                </p>
                {stage.trace.target === "device" && stage.cloudAsk !== "unavailable" && online && (
                  <Button type="button" size="sm" variant="outline" disabled={stage.cloudAsk === "checking"} onClick={() => void askCloud()} className="pointer-coarse:h-11">
                    <Cloud aria-hidden />
                    {stage.cloudAsk === "checking" ? "Asking the cloud…" : "Check with the cloud"}
                  </Button>
                )}
                {stage.cloudAsk === "unavailable" && <p className="text-caption text-muted-foreground">The cloud can't check it here right now.</p>}
              </div>
            )}

            {question !== "skipped" && (
              <section aria-labelledby="one-question" className="space-y-2 rounded-lg border bg-muted p-4">
                <h3 id="one-question" className="font-display text-title-s font-semibold">
                  One question for you
                </h3>
                <p className="text-body">{stage.result.followUp}</p>
                {question === "answering" ? (
                  <p className="text-caption text-muted-foreground">Add your answer to your explanation, then check again.</p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={() => { setQuestion("answering"); edit(); }} className="pointer-coarse:h-11">
                    Answer it
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setQuestion("skipped")} className="pointer-coarse:h-11">
                    Skip
                  </Button>
                </div>
              </section>
            )}
          </section>
        </>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <Button asChild variant="ghost" className="pointer-coarse:h-11">
          <Link to={back}>
            <ArrowLeft aria-hidden />
            Back to {concept.title}
          </Link>
        </Button>
      </footer>
    </Page>
  );
}
