import { AlertTriangle, Camera, CheckCircle2, Clock, Flag, ImagePlus, Keyboard, Lock, Pencil } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { ResultChip } from "@/features/route";
import { MicButton } from "@/features/voice/MicButton";
import { isPhoneDevice } from "@/kernel/platform";
import { deviceOnlyNow, getKernel, useRuntime } from "@/kernel/runtime";
import { useTitle } from "@/lib/useTitle";
import { CropStep } from "./Crop";
import { solveTask } from "./lib/flow";
import { preparePhoto, type CropBox } from "./lib/image";
import { snapSession, useSnap } from "./lib/instance";
import { MAX_HINTS } from "./lib/prompts";
import type { HintRow, Snap } from "./lib/session";

const LEAD = "Hints stop before the answer. The worked solution uses the cloud, only when you ask.";
const card = "rounded-[12px] border border-line bg-surface p-4";
const field = "w-full resize-y rounded-control border border-line bg-paper p-3 text-small outline-none focus-visible:border-cloud";

/** Snap & Solve: photograph, upload or type a question; hints first (on the device where possible), then a checked worked solution on request. */
export function Component() {
  useTitle("Snap & Solve");
  const { snapId } = useParams();
  const snap = useSnap(snapId);
  return (
    <div className="mx-auto flex w-full max-w-[980px] flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-h1">Snap &amp; Solve</h1>
        <p className="text-small text-ink-2">{LEAD}</p>
      </header>
      {snap ? <Session snap={snap} /> : <Capture />}
    </div>
  );
}

function Capture() {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [picked, setPicked] = useState<File | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const go = (id: string | null) => id && navigate(`/snap/${id}`);

  function pick(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    if (!file.type.startsWith("image/")) return setProblem("That file is not a photo. Try another, or type the question.");
    setPicked(file);
  }

  async function read(crop: CropBox | null) {
    if (!picked) return;
    setOpening(true);
    try {
      const { photo, previewUrl } = await preparePhoto(picked, crop);
      go(await snapSession.startPhoto(photo, previewUrl));
    } catch {
      setPicked(null);
      setProblem("That file would not open. Try another photo, or type the question.");
    } finally {
      setOpening(false);
    }
  }

  if (picked) {
    return (
      <section aria-label="Choose what to read" className={card}>
        <CropStep file={picked} busy={opening} onRead={(crop) => void read(crop)} onCancel={() => setPicked(null)} />
      </section>
    );
  }

  return (
    <section aria-label="Add a question" className={`${card} flex flex-col gap-4`}>
      <input ref={upload} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Choose a photo of the question" onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ""))} />
      <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label="Take a photo of the question" onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ""))} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={opening} onClick={() => camera.current?.click()}>
          <Camera aria-hidden="true" className="size-4" /> Take photo
        </Button>
        <Button size="sm" variant="outline" disabled={opening} onClick={() => upload.current?.click()}>
          <ImagePlus aria-hidden="true" className="size-4" /> Upload
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-small text-danger">
          {problem}
        </p>
      )}
      <form
          className="flex flex-col gap-3"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            go(snapSession.startTyped(text));
          }}
        >
          <label htmlFor="snap-typed" className="text-small font-medium">
            Or type the question
          </label>
          <textarea id="snap-typed" value={text} onChange={(e) => setText(e.target.value)} rows={4} className={field} />
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={!text.trim()}>
              Get hints
            </Button>
            <MicButton label="Speak the question" field={{ value: text, set: setText }} />
          </div>
        </form>
    </section>
  );
}

function Session({ snap }: { snap: Snap }) {
  const navigate = useNavigate();
  const runtime = useRuntime();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const newest = useRef<HTMLParagraphElement>(null);
  const shown = useRef(snap.hints.length);

  // A new hint takes focus, so a screen reader reads it.
  useEffect(() => {
    if (snap.hints.length > shown.current) newest.current?.focus();
    shown.current = snap.hints.length;
  }, [snap.hints.length]);

  // Where the worked solution would run right now, so a refusal (device-only) shows before the button is pressed.
  const planned = useMemo(() => {
    const decision = getKernel()?.plan(solveTask(snap.question || "question"));
    return !decision ? "cloud" : decision.action === "run" ? decision.target : decision.action === "queue" ? "queued" : "blocked";
  }, [snap.question, runtime.online, runtime.device, runtime.routePref]); // eslint-disable-line react-hooks/exhaustive-deps

  if (snap.stage === "reading") {
    return (
      <>
        <Photo snap={snap} />
        <p role="status" className="text-small text-ink-2">
          {runtime.online && !deviceOnlyNow() ? "Reading the question…" : "Reading the question on this device…"}
        </p>
      </>
    );
  }

  if (snap.stage === "queued") {
    return (
      <>
        <Photo snap={snap} />
        <section className={`${card} flex flex-col gap-3`}>
          <Chip tone="offline" className="self-start">
            Waiting for a connection
          </Chip>
          <p className="text-small">{isPhoneDevice ? "Reading a photo uses the cloud on this phone, so it runs when you are back online." : "You are offline. This runs when you are back online."}</p>
          <Button variant="ghost" size="sm" className="self-start" onClick={() => void snapSession.cancel(snap.id).then(() => (snapSession.discard(snap.id), navigate("/snap")))}>
            Cancel
          </Button>
        </section>
      </>
    );
  }

  if (snap.stage !== "read") {
    const message =
      snap.stage === "no-question"
        ? snap.seen
          ? `No clear question found. What the reader saw: ${snap.seen.replace(/\.$/, "")}. Crop to the question, try another photo, or type it.`
          : "No question found in this photo. Crop to the question, try another photo, or type it."
        : snap.stage === "empty"
          ? "The reader sent back nothing, twice. That is on our side, not your photo. Try this one again."
        : snap.stage === "needs-connection"
          ? "Reading a photo needs a connection on this device. Type the question to get hints now, or try again online."
          : snap.stage === "blocked"
            ? snap.blocked === "CLOUD_LIMIT_REACHED"
              ? "Today's cloud allowance is used up, and this device cannot read photos yet. Type the question instead."
              : snap.blocked === "OFFLINE"
                ? "You are offline, and this device cannot read photos yet. Type the question, or try again online."
                : "Device-only is on, and this device cannot read photos yet. Type the question instead."
            : "Reading failed: the cloud did not answer. Try again, or type the question.";
    return (
      <>
        <Photo snap={snap} />
        <section role="alert" className={`${card} flex flex-col gap-3`}>
          <p className="text-small">{message}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => navigate("/snap")}>
              <Camera aria-hidden="true" className="size-4" /> Another photo
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void snapSession.retryRead(snap.id)}>
              Try this one again
            </Button>
          </div>
        </section>
      </>
    );
  }

  const writing = snap.hintStatus === "writing";
  const solution = snap.solution;
  const deviceOnlyBlocked = (solution.status === "blocked" && solution.code === "NEEDS_CLOUD_BUT_DEVICE_ONLY") || (planned === "blocked" && solution.status === "idle");
  const limitReached = solution.status === "blocked" && solution.code === "CLOUD_LIMIT_REACHED";

  function save(event: FormEvent) {
    event.preventDefault();
    snapSession.editQuestion(snap.id, draft);
    setEditing(false);
  }

  return (
    <>
      {limitReached && (
        <p role="status" className="rounded-control bg-offline-soft p-3 text-small text-offline">
          Today&apos;s cloud allowance is used up, so worked solutions are paused. Hints on this device still work.
        </p>
      )}
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-3">
          <Photo snap={snap} />
          <section aria-labelledby="read-h" className="flex flex-col gap-2.5 rounded-[12px] border border-line px-4 py-3.5">
            <h2 id="read-h" className="text-small font-medium text-ink-2">{snap.source === "photo" ? "We read this as" : "Your question"}</h2>
            {editing ? (
              <form onSubmit={save} className="flex flex-col gap-3">
                <label htmlFor="snap-edit" className="sr-only">
                  Edit the question
                </label>
                <textarea id="snap-edit" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} className={field} />
                <div className="flex gap-2">
                  <Button type="submit" size="sm" disabled={!draft.trim()}>
                    Save
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <>
                <Markdown>{snap.question}</Markdown>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  {snap.readTrace && !snap.edited && <ResultChip trace={snap.readTrace} />}
                  <button
                    type="button"
                    className="inline-flex h-7 items-center gap-1.5 rounded-[7px] px-1.5 text-small text-ink-2 hover:bg-surface-2 hover:text-ink"
                    onClick={() => {
                      setDraft(snap.question);
                      setEditing(true);
                    }}
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                    {snap.source === "photo" ? "Not right? Edit" : "Edit"}
                  </button>
                </div>
              </>
            )}
          </section>
          <Button variant="outline" size="sm" onClick={() => navigate("/snap")} className="self-start">
            <Camera aria-hidden="true" /> New question
          </Button>
        </div>

        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-4">
          {solution.status === "done" ? (
            <SolutionCard snap={snap} />
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-h3">Hints</h2>
                {writing && (
                  <span role="status" className="text-small text-ink-2">
                    {isPhoneDevice || runtime.device !== "ready" ? "Asking the cloud…" : "Writing on this device…"}
                  </span>
                )}
              </div>
              <Ladder snap={snap} newest={newest} />
              <HintStatus snap={snap} />
              {snap.hints.length >= MAX_HINTS && (
                <section className={`${card} flex flex-col gap-3`}>
                  <p className="flex items-start gap-2 text-small">
                    <Flag aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink-2" />
                    {deviceOnlyBlocked ? "Hints stop before the answer." : "Hints stop before the answer. Still stuck? See the full worked solution."}
                  </p>
                  {deviceOnlyBlocked ? (
                    <p className="text-small text-ink-2">Device-only is on, so worked solutions are off.</p>
                  ) : solution.status === "queued" ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <Chip tone="offline">Waiting for a connection</Chip>
                      <Button variant="ghost" size="sm" onClick={() => void snapSession.cancel(snap.id)}>
                        Cancel
                      </Button>
                    </div>
                  ) : solution.status === "working" ? (
                    <p role="status" className="text-small text-ink-2">
                      Asking the cloud for a worked solution, then checking it by running the calculation…
                    </p>
                  ) : (
                    !limitReached && (
                      <div className="flex flex-wrap items-center gap-3">
                        <Button size="sm" onClick={() => void snapSession.showSolution(snap.id)}>
                          Show worked solution
                        </Button>
                        <Chip tone="cloud">Cloud</Chip>
                      </div>
                    )
                  )}
                  {solution.status === "failed" && (
                    <p role="alert" className="text-small text-danger">
                      That did not work. Try again.
                    </p>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}

function Photo({ snap }: { snap: Snap }) {
  const [gone, setGone] = useState(false);
  if (!snap.photoUrl) return null;
  // The preview is a temporary address in this tab; if the browser no longer has it, say so instead of showing a broken image.
  if (gone) return <p className={`${card} text-small text-ink-2`}>The photo is no longer available. The question below is kept.</p>;
  return <img onError={() => setGone(true)} src={snap.photoUrl} alt={snap.question ? `Photo of a question: ${snap.question.replace(/\$/g, "")}` : "Photo of a question"} className="h-[200px] w-full rounded-[12px] border border-line bg-surface-2 object-contain" />;
}

function Ladder({ snap, newest }: { snap: Snap; newest: React.RefObject<HTMLParagraphElement | null> }) {
  const next = snap.hints.length + 1;
  const busy = snap.hintStatus === "writing" || snap.hintStatus === "queued";
  return (
    <ol aria-live="polite" className="divide-y divide-line rounded-[12px] border border-line bg-surface">
      {snap.hints.map((hint: HintRow, index) => (
        <li key={index} className="px-4 py-3">
          <p className="flex items-center gap-2 text-caption font-medium text-ink-2">
            Hint {index + 1}
            {hint.trace && <ResultChip trace={hint.trace} />}
          </p>
          <p ref={index === snap.hints.length - 1 ? newest : undefined} tabIndex={-1} className="mt-1 text-small outline-none">
            <Markdown inline>{hint.text}</Markdown>
          </p>
        </li>
      ))}
      {next <= MAX_HINTS && snap.hintStatus !== "writing" && snap.hintStatus !== "queued" && (
        <li className="px-4 py-3">
          <p className="text-caption font-medium text-ink-2">Hint {next}</p>
          <div className="mt-1 flex items-center gap-2 text-ink-2">
            <Lock aria-hidden="true" className="size-4" />
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void snapSession.showHint(snap.id)}>
              Show hint {next}
            </Button>
          </div>
        </li>
      )}
    </ol>
  );
}

function HintStatus({ snap }: { snap: Snap }) {
  if (snap.hintStatus === "queued") {
    return (
      <section className={`${card} flex flex-wrap items-center gap-3`}>
        <Chip tone="offline">Waiting for a connection</Chip>
        <span className="text-small">This hint is written when you are back online.</span>
        <Button variant="ghost" size="sm" onClick={() => void snapSession.cancel(snap.id)}>
          Cancel
        </Button>
      </section>
    );
  }
  if (snap.hintStatus === "failed" || snap.hintStatus === "blocked") {
    const reason =
      snap.hintStatus === "failed"
        ? "That hint did not get written."
        : snap.hintBlocked === "CLOUD_LIMIT_REACHED"
          ? "Today's cloud allowance is used up, and this device cannot write hints yet."
          : "Hints need the on-device model or a connection right now.";
    return (
      <section role="alert" className="flex flex-wrap items-center gap-3">
        <p className={snap.hintStatus === "failed" ? "text-small text-danger" : "text-small"}>{reason}</p>
        <Button variant="outline" size="sm" onClick={() => void snapSession.showHint(snap.id)}>
          Try again
        </Button>
      </section>
    );
  }
  return null;
}

function SolutionCard({ snap }: { snap: Snap }) {
  if (snap.solution.status !== "done") return null;
  const { solution } = snap.solution;
  const { check } = solution;
  return (
    <section aria-labelledby="sol-h" className="flex flex-col gap-3.5 rounded-[12px] border border-line px-[18px] py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id="sol-h" className="text-h3">Worked solution</h2>
        <ResultChip trace={solution.trace} />
      </div>
      {check.status === "mismatch" && (
        <p role="alert" className="flex items-start gap-2 rounded-[8px] bg-warn-soft px-3 py-2 text-small text-warn">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          The worked answer and the calculation do not agree. Treat this solution with care and check it with your teacher.
        </p>
      )}
      <Markdown>{solution.text}</Markdown>
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {check.status === "confirmed" && (
          <>
            <Chip tone="success">
              <CheckCircle2 aria-hidden="true" className="size-3.5" /> Checked by running the calculation
            </Chip>
            <ResultChip trace={check.trace} />
          </>
        )}
        {check.status === "unchecked" && (
          <span className="flex items-center gap-1.5 text-caption text-ink-2">
            <Clock aria-hidden="true" className="size-3.5" />
            {check.reason === "no-number" ? "Not a single number, so there was nothing to calculate it against." : "The calculation check could not run for this answer."}
          </span>
        )}
        <span className="ml-auto text-caption text-ink-2">Hints end once you have seen the solution.</span>
      </div>
    </section>
  );
}
