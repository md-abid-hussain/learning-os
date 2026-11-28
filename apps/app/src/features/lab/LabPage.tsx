import { CheckCircle2, FlaskConical, Lightbulb, RefreshCw, XCircle } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { getKernel, useRuntime, deviceOnlyNow } from "@/kernel/runtime";
import { useAllPacks } from "@/features/study/lib/usePacks";
import { useTitle } from "@/lib/useTitle";
import { withoutModelTier } from "@/lib/modelTier";
import { VisualBlocks } from "@/visuals/VisualBlocks";
import type { VisualEnvelope } from "@learning-os/schema";
import { checkAnswer, setExercise, type CheckResult, type Exercise } from "./lib/exercise";

type Stage =
  | { name: "idle" }
  | { name: "setting" }
  | { name: "ready"; exercise: Exercise; block: VisualEnvelope }
  | { name: "failed"; message: string };

const field = "h-10 rounded-control border border-line bg-surface px-3 text-small";

/**
 * The Lab (C13, D3): pick a concept from your units and get a hands-on exercise with a block the app already renders (code
 * to run, a simulation, a plot, a figure), then your answer is checked. The device and cloud tools that used to live here are
 * in Settings → Device and cloud; old `/lab?tab=` links go there. `/lab?pack=…&concept=…` opens on that concept.
 */
export function Component() {
  useTitle("Lab");
  const [params, setParams] = useSearchParams();
  const oldTab = params.get("tab");
  const packs = useAllPacks();
  const { online } = useRuntime();
  const [stage, setStage] = useState<Stage>({ name: "idle" });

  const packId = params.get("pack") ?? packs?.[0]?.row.id ?? "";
  const current = packs?.find((p) => p.row.id === packId) ?? packs?.[0];
  const conceptId = params.get("concept") ?? current?.pack.concepts[0]?.id ?? "";
  const concept = current?.pack.concepts.find((c) => c.id === conceptId) ?? current?.pack.concepts[0];

  // A new concept clears the exercise of the old one.
  useEffect(() => setStage({ name: "idle" }), [current?.row.id, concept?.id]);

  // Opened from a unit ("Try it in the Lab", `&start=1`): set the exercise at once, then drop the flag so a reload does not repeat it.
  const autoStart = params.get("start") === "1";
  useEffect(() => {
    if (!autoStart || !current || !concept) return;
    setParams({ pack: current.row.id, concept: concept.id }, { replace: true });
    void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, current?.row.id, concept?.id]);

  if (oldTab) return <Navigate to={`/settings/device?tab=${encodeURIComponent(oldTab)}`} replace />;

  async function start(avoid?: string) {
    const kernel = getKernel();
    if (!kernel || !current || !concept) return;
    setStage({ name: "setting" });
    const cloud = online && !deviceOnlyNow();
    const out = await setExercise(kernel, { unitTitle: withoutModelTier(current.pack.title), concept, subject: current.pack.subject ?? current.pack.subjectProfile, cloud, avoid });
    if (out.status === "ready") setStage({ name: "ready", exercise: out.exercise, block: out.block });
    else setStage({ name: "failed", message: out.status === "queued" ? "Setting an exercise needs a connection. Try again when you are online." : out.message });
  }

  return (
    <div className="touch-44 flex max-w-[860px] flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-h1">Lab</h1>
        <p className="text-body text-ink-2">Pick a concept from your units. You get an exercise to do with code, a simulation, a plot or a figure, and your answer is checked.</p>
      </header>

      {packs === undefined ? null : packs.length === 0 ? (
        <section className="flex flex-col items-start gap-3 rounded-card border border-dashed border-line p-6">
          <h2 className="text-h3">No units yet</h2>
          <p className="text-small text-ink-2">The Lab sets exercises on the units you study. Add a course, or try a sample course from Home.</p>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link to="/course/new">New course</Link>
            </Button>
            <Button asChild size="sm" variant="ghost">
              <Link to="/">Home</Link>
            </Button>
          </div>
        </section>
      ) : (
        <>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void start();
            }}
          >
            <label className="flex flex-col gap-1 text-small font-medium text-ink-2">
              Unit
              <select className={`${field} max-w-[280px] text-ink`} value={current?.row.id ?? ""} onChange={(e) => setParams({ pack: e.target.value }, { replace: true })}>
                {packs.map((p) => (
                  <option key={p.row.id} value={p.row.id}>
                    {withoutModelTier(p.pack.title)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-small font-medium text-ink-2">
              Concept
              <select className={`${field} max-w-[320px] text-ink`} value={concept?.id ?? ""} onChange={(e) => setParams({ pack: current?.row.id ?? "", concept: e.target.value }, { replace: true })}>
                {(current?.pack.concepts ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" disabled={!concept || stage.name === "setting"}>
              <FlaskConical aria-hidden="true" className="size-4" />
              {stage.name === "setting" ? "Setting…" : "Set an exercise"}
            </Button>
          </form>

          {stage.name === "setting" && (
            <p role="status" className="text-small text-ink-2">
              Writing an exercise on {concept?.title}, then building its block…
            </p>
          )}
          {stage.name === "failed" && (
            <p role="alert" className="text-small text-danger">
              {stage.message}
            </p>
          )}
          {stage.name === "ready" && <ExerciseCard key={stage.exercise.title} exercise={stage.exercise} block={stage.block} onAnother={() => void start(stage.exercise.title)} />}
        </>
      )}
    </div>
  );
}

function ExerciseCard({ exercise, block, onAnother }: { exercise: Exercise; block: VisualEnvelope; onAnother: () => void }) {
  const [answer, setAnswer] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [hint, setHint] = useState(false);
  const blocks = useMemo(() => block, [block]);

  async function check(event: FormEvent) {
    event.preventDefault();
    const kernel = getKernel();
    if (!kernel || !answer.trim()) return;
    setChecking(true);
    setResult(await checkAnswer(kernel, exercise, answer.trim()));
    setChecking(false);
  }

  const right = result?.status === "checked" && result.correct;
  return (
    <section aria-label="Exercise" className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 shadow-card">
      <h2 className="text-h3">{exercise.title}</h2>
      <div className="text-body [&_ol]:my-1 [&_p]:my-1">
        <Markdown>{exercise.instructions}</Markdown>
      </div>
      <VisualBlocks input={blocks} />
      <form onSubmit={(e) => void check(e)} className="flex flex-col gap-2">
        <label htmlFor="lab-answer" className="text-body font-medium">
          <Markdown inline>{exercise.question}</Markdown>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input id="lab-answer" value={answer} onChange={(e) => setAnswer(e.target.value)} disabled={right} className={`${field} min-w-[220px] flex-1`} placeholder="Your answer" autoComplete="off" />
          <Button type="submit" disabled={!answer.trim() || checking || right}>
            {checking ? "Checking…" : "Check"}
          </Button>
          {!hint && !right && (
            <Button type="button" variant="ghost" onClick={() => setHint(true)}>
              <Lightbulb aria-hidden="true" className="size-4" /> Hint
            </Button>
          )}
        </div>
      </form>
      {hint && !right && (
        <p className="rounded-control bg-surface-2 p-3 text-small">
          <Markdown inline>{exercise.hint}</Markdown>
        </p>
      )}
      {result?.status === "failed" && (
        <p role="alert" className="text-small text-danger">
          The check did not run. Try again.
        </p>
      )}
      {result?.status === "checked" && (
        <div role="status" className={`flex items-start gap-2 rounded-control p-3 text-small ${result.correct ? "bg-device-soft text-ink" : "bg-offline-soft text-ink"}`}>
          {result.correct ? <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-device" /> : <XCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />}
          <span>
            <Markdown inline>{result.feedback}</Markdown>
          </span>
        </div>
      )}
      {right && (
        <div className="text-small leading-6 text-ink-2">
          <Markdown>{exercise.explanation}</Markdown>
        </div>
      )}
      <Button variant="outline" size="sm" className="self-start" onClick={onAnother}>
        <RefreshCw aria-hidden="true" className="size-4" /> Another exercise
      </Button>
    </section>
  );
}
