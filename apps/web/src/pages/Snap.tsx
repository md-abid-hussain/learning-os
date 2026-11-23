import { useEffect, useRef, useState, type FormEvent } from "react";
import { PolicyNotice } from "@/components/PolicyNotice";
import { useNavigate, useParams } from "react-router";
import { AlertTriangle, Camera, CheckCircle2, Clock, Flag, ImagePlus, Keyboard, Lock } from "lucide-react";
import { useRuntime } from "@/ai/runtime";
import { usePlannedRun } from "@/ai/usePlannedRun";
import { REASON_SHORT } from "@/components/ai/labels";
import { RunBadge, RunHint } from "@/components/ai/RunBadge";
import { Banner } from "@/components/Banner";
import { RelatedConcepts } from "@/components/study/RelatedConcepts";
import { DictationMic } from "@/components/study/DictationMic";
import { Markdown } from "@/components/Markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { isPhoneDevice } from "@/lib/platform";
import { useTitle } from "@/lib/useTitle";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { solveTask } from "@/snap/flow";
import { preparePhoto } from "@/snap/image";
import { snapSession, useSnap } from "@/snap/instance";
import { MAX_HINTS } from "@/snap/prompts";
import type { HintRow, Snap } from "@/snap/session";
import { Page, PageHead } from "./Page";

const LEAD = "Hints stop before the answer. The worked solution uses the cloud, only if you ask.";

/** Snap & Solve: photograph, upload or type a question; hints first (on the device where possible), then a checked worked solution on request. */
export function Snap() {
  useTitle("Snap & Solve");
  const { snapId } = useParams();
  const snap = useSnap(snapId);
  return snap ? <Session snap={snap} /> : <Capture />;
}

function Capture() {
  const { workspace } = useWorkspace();
  const navigate = useNavigate();
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const go = (id: string | null) => id && navigate(`/w/${workspace.id}/snap/${id}`);

  async function pick(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    try {
      const { photo, previewUrl } = await preparePhoto(file);
      go(await snapSession.startPhoto(photo, previewUrl));
    } catch {
      setProblem("We couldn't open that file. Try another photo, or type the question.");
    }
  }

  return (
    <Page>
      <PageHead title="Snap & Solve" sub={LEAD} />
      <PolicyNotice where="learn" />
      <section aria-label="Add a question" className="space-y-4 rounded-lg border bg-card p-6">
        <input ref={upload} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Choose a photo of the question" onChange={(e) => void pick(e.target.files?.[0])} />
        <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label="Take a photo of the question" onChange={(e) => void pick(e.target.files?.[0])} />
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => camera.current?.click()} className="pointer-coarse:h-11">
            <Camera aria-hidden /> Take photo
          </Button>
          <Button variant="secondary" onClick={() => upload.current?.click()} className="pointer-coarse:h-11">
            <ImagePlus aria-hidden /> Upload a photo
          </Button>
          <Button variant="ghost" onClick={() => setTyping(true)} className="pointer-coarse:h-11">
            <Keyboard aria-hidden /> Type the question
          </Button>
        </div>
        {problem && (
          <p role="alert" className="text-body text-destructive">
            {problem}
          </p>
        )}
        {typing && (
          <form
            className="space-y-3"
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              go(snapSession.startTyped(text));
            }}
          >
            <label htmlFor="snap-typed" className="block text-body font-medium">
              Your question
            </label>
            <Textarea id="snap-typed" autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder="Solve for x: 3(x − 2) + 4 = 19" aria-describedby="snap-typed-dictation" />
            <DictationMic fieldKey="snap.typed" statusId="snap-typed-dictation" vocabulary={[]} language="en" apply={(update) => setText(update)} />
            <Button type="submit" disabled={!text.trim()} className="pointer-coarse:h-11">
              Get hints
            </Button>
          </form>
        )}
      </section>
    </Page>
  );
}

function Session({ snap }: { snap: Snap }) {
  const { workspace } = useWorkspace();
  const navigate = useNavigate();
  const runtime = useRuntime();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const newest = useRef<HTMLParagraphElement>(null);
  const shown = useRef(snap.hints.length);
  const base = `/w/${workspace.id}/snap`;

  // A new hint takes focus, so a screen reader reads it.
  useEffect(() => {
    if (snap.hints.length > shown.current) newest.current?.focus();
    shown.current = snap.hints.length;
  }, [snap.hints.length]);

  const planned = usePlannedRun(solveTask(snap.question || "question"));
  const newPhoto = (
    <Button variant="outline" onClick={() => navigate(base)} className="pointer-coarse:h-11">
      <Camera aria-hidden /> New photo
    </Button>
  );

  if (snap.stage === "reading") {
    return (
      <Page>
        <PageHead title="Snap & Solve" sub={LEAD} action={newPhoto} />
        <Photo snap={snap} />
        <p role="status" className="text-body text-muted-foreground">
          {runtime.device === "ready" && !isPhoneDevice ? "Reading the question on this device…" : "Asking the cloud…"}
        </p>
      </Page>
    );
  }

  if (snap.stage === "queued") {
    return (
      <Page>
        <PageHead title="Snap & Solve" action={newPhoto} />
        <Photo snap={snap} />
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="font-display text-title-s font-semibold">{isPhoneDevice ? "Hints for this photo" : "Reading your photo"}</h2>
          <RunBadge target="queued" />
          <p className="text-body">
            {isPhoneDevice
              ? "You're offline. Reading the photo and writing hints use the cloud on this phone, so they'll run when you're back online."
              : "You're offline. This will run when you're back online."}
          </p>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void snapSession.cancel(snap.id).then(() => (snapSession.discard(snap.id), navigate(base)))}
            className="pointer-coarse:h-11"
          >
            Cancel
          </Button>
        </section>
        {isPhoneDevice && <p className="text-caption text-muted-foreground">On a computer with offline tutoring set up, hints work offline.</p>}
      </Page>
    );
  }

  if (snap.stage !== "read") {
    const message =
      snap.stage === "unreadable"
        ? "We couldn't read that photo clearly. Try again with the question flat and well lit, or type it."
        : snap.stage === "needs-connection"
          ? "Reading a photo needs a connection on this device. Type the question to get hints now, or try again when you're online."
          : snap.stage === "blocked"
            ? "Your workspace keeps this on your device, and this device can't read photos yet. Type the question instead."
            : "We couldn't read that photo. Try again, or type the question.";
    return (
      <Page>
        <PageHead title="Snap & Solve" action={newPhoto} />
        <Photo snap={snap} />
        <section role="alert" className="space-y-3 rounded-lg border bg-card p-4">
          <p className="text-body">{message}</p>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => navigate(base)} className="pointer-coarse:h-11">
              <Camera aria-hidden /> Take another photo
            </Button>
            <Button variant="ghost" onClick={() => void snapSession.retryRead(snap.id)} className="pointer-coarse:h-11">
              Try this photo again
            </Button>
          </div>
        </section>
      </Page>
    );
  }

  const header = snap.hints.find((h) => h.trace)?.trace ?? null;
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
    <Page>
      <PageHead title="Snap & Solve" sub={LEAD} action={newPhoto} />
      <PolicyNotice where="learn" />
      {limitReached && (
        <Banner
          tone="warning"
          title="Worked solutions are paused"
          text={`Your workspace has used today's cloud allowance. ${runtime.device === "ready" && !isPhoneDevice ? "Hints on this device still work. " : ""}Ask your teacher if you need a worked solution sooner.`}
        />
      )}
      <div className="grid gap-6 min-[760px]:grid-cols-2">
        <div className="space-y-4">
          <Photo snap={snap} />
          <section aria-label="We read this as" className="space-y-3 rounded-lg border bg-card p-4">
            <p className="text-caption uppercase tracking-wide text-muted-foreground">{snap.source === "photo" ? "We read this as" : "Your question"}</p>
            {editing ? (
              <form onSubmit={save} className="space-y-3">
                <label htmlFor="snap-edit" className="sr-only">
                  Edit the question
                </label>
                <Textarea id="snap-edit" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} />
                <div className="flex gap-2">
                  <Button type="submit" size="sm" disabled={!draft.trim()} className="pointer-coarse:h-11">
                    Save
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)} className="pointer-coarse:h-11">
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <>
                <div className="font-reading text-body-l">
                  <Markdown>{snap.question}</Markdown>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {snap.readTrace && !snap.edited && <RunBadge target={snap.readTrace.target} fellBack={snap.readTrace.fellBack} reason={REASON_SHORT[snap.readTrace.reason]} trace={snap.readTrace} />}
                  <button
                    type="button"
                    className="min-h-11 text-body text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    onClick={() => {
                      setDraft(snap.question);
                      setEditing(true);
                    }}
                  >
                    {snap.source === "photo" ? "That's not right: edit the question" : "Edit the question"}
                  </button>
                </div>
              </>
            )}
          </section>
          <RelatedConcepts question={snap.question} />
        </div>

        <div className="space-y-4">
          {solution.status === "done" ? (
            <SolutionCard snap={snap} />
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-title-s font-semibold">Hints</h2>
                {writing ? (
                  <span role="status" className="text-caption text-muted-foreground">
                    {header?.target === "cloud" || isPhoneDevice || runtime.device !== "ready" ? "Asking the cloud…" : "Writing on this device…"}
                  </span>
                ) : (
                  header && <RunBadge target={header.target} fellBack={header.fellBack} reason={runtime.online ? REASON_SHORT[header.reason] : "offline"} trace={header} />
                )}
              </div>
              <Ladder snap={snap} header={header?.target ?? null} newest={newest} />
              <HintStatus snap={snap} />
              {snap.hints.length >= MAX_HINTS && (
                <section className="space-y-3 rounded-lg border bg-card p-4">
                  <p className="flex items-start gap-2 text-body">
                    <Flag aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    {deviceOnlyBlocked ? "Hints stop before the answer." : "Hints stop before the answer. If you're still stuck, see the full worked solution."}
                  </p>
                  {deviceOnlyBlocked ? (
                    <p className="text-caption text-muted-foreground">Your workspace keeps this on your device, so worked solutions are off.</p>
                  ) : solution.status === "queued" ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <RunBadge target="queued" />
                      <span className="text-body">Worked solution will run when you're back online.</span>
                      <Button variant="ghost" size="sm" onClick={() => void snapSession.cancel(snap.id)} className="pointer-coarse:h-11">
                        Cancel
                      </Button>
                    </div>
                  ) : solution.status === "working" ? (
                    <p role="status" className="text-body text-muted-foreground">
                      Asking the cloud for a worked solution, then checking it by running the calculation…
                    </p>
                  ) : (
                    !limitReached && (
                      <div className="flex flex-wrap items-center gap-3">
                        <Button onClick={() => void snapSession.showSolution(snap.id)} className="pointer-coarse:h-11">
                          Show worked solution
                        </Button>
                        <RunHint target="cloud" />
                      </div>
                    )
                  )}
                  {solution.status === "failed" && <p role="alert" className="text-body text-destructive">We couldn't get a worked solution. Try again.</p>}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </Page>
  );
}

function Photo({ snap }: { snap: Snap }) {
  const [gone, setGone] = useState(false);
  if (!snap.photoUrl) return null;
  // The preview is a temporary address in this tab; if the browser no longer has it, say so instead of showing a broken image.
  if (gone) return <p className="rounded-lg border bg-card p-3 text-body text-muted-foreground">The photo is no longer available. The question below is kept.</p>;
  return <img onError={() => setGone(true)} src={snap.photoUrl} alt={snap.question ? `Photo of a question: ${snap.question.replace(/\$/g, "")}` : "Photo of a question"} className="max-h-72 w-full rounded-lg border object-contain" />;
}

function Ladder({ snap, header, newest }: { snap: Snap; header: "device" | "cloud" | null; newest: React.RefObject<HTMLParagraphElement | null> }) {
  const next = snap.hints.length + 1;
  const busy = snap.hintStatus === "writing" || snap.hintStatus === "queued";
  return (
    <ol aria-live="polite" className="space-y-3">
      {snap.hints.map((hint: HintRow, index) => (
        <li key={index} className="rounded-lg border bg-card p-3">
          <p className="flex items-center gap-2 text-caption font-medium text-muted-foreground">
            Hint {index + 1}
            {hint.trace && header && hint.trace.target !== header && <RunBadge target={hint.trace.target} fellBack={hint.trace.fellBack} trace={hint.trace} />}
          </p>
          <p ref={index === snap.hints.length - 1 ? newest : undefined} tabIndex={-1} className="mt-1 outline-none">
            <Markdown inline>{hint.text}</Markdown>
          </p>
        </li>
      ))}
      {next <= MAX_HINTS && !(snap.hintStatus === "writing") && snap.hintStatus !== "queued" && (
        <li className="rounded-lg border bg-card p-3">
          <p className="text-caption font-medium text-muted-foreground">Hint {next}</p>
          <div className="mt-1 flex items-center gap-2 text-muted-foreground">
            <Lock aria-hidden className="size-4" />
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void snapSession.showHint(snap.id)} className="pointer-coarse:h-11">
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
      <section className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
        <RunBadge target="queued" />
        <span className="text-body">You're offline. This hint will be written when you're back online.</span>
        <Button variant="ghost" size="sm" onClick={() => void snapSession.cancel(snap.id)} className="pointer-coarse:h-11">
          Cancel
        </Button>
      </section>
    );
  }
  if (snap.hintStatus === "failed" || snap.hintStatus === "blocked") {
    const reason =
      snap.hintStatus === "failed"
        ? "We couldn't write that hint."
        : snap.hintBlocked === "CLOUD_LIMIT_REACHED"
          ? "Your workspace has used today's cloud allowance, and this device can't write hints yet."
          : "Hints need the on-device model or a connection right now.";
    return (
      <section role="alert" className="flex flex-wrap items-center gap-3">
        <p className={snap.hintStatus === "failed" ? "text-body text-destructive" : "text-body"}>{reason}</p>
        <Button variant="secondary" size="sm" onClick={() => void snapSession.showHint(snap.id)} className="pointer-coarse:h-11">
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
    <section aria-label="Worked solution" className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-title-s font-semibold">Worked solution</h2>
        <RunBadge target={solution.trace.target} size="md" reason={REASON_SHORT[solution.trace.reason]} trace={solution.trace} />
      </div>
      {check.status === "mismatch" && (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-warning-soft p-3 text-body text-warning">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          The worked answer and the calculation don't agree, so treat this solution with care and check it with your teacher.
        </p>
      )}
      <div className="font-reading text-body-l">
        <Markdown>{solution.text}</Markdown>
      </div>
      {check.status === "confirmed" && (
        <Badge variant="success" className="gap-1.5">
          <CheckCircle2 aria-hidden /> Answer checked by running the calculation
        </Badge>
      )}
      {check.status === "unchecked" && (
        <p className="flex items-center gap-2 text-caption text-muted-foreground">
          <Clock aria-hidden className="size-3.5" />
          {check.reason === "no-number" ? "This answer isn't a number, so there was no calculation to check it against." : "We couldn't check this answer by running the calculation."}
        </p>
      )}
      <p className="text-caption text-muted-foreground">Hints are over once you've seen the solution. Use "New photo" to try another question.</p>
    </section>
  );
}
