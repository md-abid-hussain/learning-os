import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Info } from "lucide-react";
import type { DoneResult, GroundingSource, GroundingSupport, Trace } from "@learning-os/kernel";
import { sourceAnchor, sourceLabel, isWebUri, withCitations } from "@/ai/citations";
import { cancelQueued, onQueuedJobDone } from "@/ai/runtime";
import { researchTask } from "@/ai/tutorTasks";
import { useKernelRun, type KernelRunState } from "@/ai/useKernelRun";
import { usePlannedRun } from "@/ai/usePlannedRun";
import { useAuth } from "@/auth/AuthProvider";
import { StreamText } from "@/components/ai/StreamText";
import { RunHint } from "@/components/ai/RunBadge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { announce } from "@/lib/live";
import { useTitle } from "@/lib/useTitle";
import { newNote, notesStore, researchNoteBody } from "@/notes/notes";
import { usePackRecord } from "@/packs/store";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { packBase } from "@/study/paths";
import { usePolicy } from "@/workspace/policyStore";
import { Page, PageHead } from "./Page";

export const RESEARCH_CAUTION = "Web sources can be wrong. Check anything important with your teacher or textbook.";

/** A finished answer that arrived after the learner was offline: the question waited, and ran when the connection came back. */
interface LateAnswer {
  text: string;
  sources: GroundingSource[];
  supports: GroundingSupport[];
  trace: Trace;
}

/**
 * Research (S6.3): a question answered from the web with Google Search grounding, and numbered sources. It is a cloud task
 * by the handoff policy, so it says so before anything runs, waits for a connection when offline, and is switched off in a
 * workspace that keeps AI on the device or when the cloud allowance is used up. A finished answer can be saved as a note
 * on the pack the question came from.
 */
export function Research() {
  useTitle("Research");
  const [params] = useSearchParams();
  const { workspace } = useWorkspace();
  const policy = usePolicy();
  const packId = params.get("pack") ?? "";
  const conceptId = params.get("concept") ?? undefined;
  const [question, setQuestion] = useState(params.get("q") ?? "");
  const [asked, setAsked] = useState<{ question: string; topic?: string } | null>(null);
  const { state, run, stop, reset } = useKernelRun();
  const [late, setLate] = useState<LateAnswer | null>(null);

  const pack = usePackRecord(workspace, packId).load;
  const stored = packId && pack.status === "ready" ? pack.value : null;
  const topic = stored && conceptId ? stored.pack.concepts.find((c) => c.id === conceptId)?.title : undefined;

  const text = question.trim();
  const planned = usePlannedRun(useMemo(() => (text ? researchTask({ question: text, topic }) : null), [text, topic]));
  const deviceOnly = policy.status === "ready" && policy.policy.deviceOnly;
  const paused = !deviceOnly && policy.limitReached;
  const unavailable = deviceOnly || paused || planned === "blocked";
  const working = state.status === "preparing" || state.status === "streaming";

  const start = () => {
    if (!text || unavailable || working) return;
    setLate(null);
    setAsked({ question: text, topic });
    void run(researchTask({ question: text, topic }));
  };

  // A question that waited for the connection shows its answer here when it has run.
  const waiting = state.status === "queued" ? state.jobId : null;
  useEffect(() => {
    if (!waiting) return;
    return onQueuedJobDone((job, result: DoneResult) => {
      if (job.id !== waiting) return;
      setLate({ text: result.text, sources: result.groundingSources ?? [], supports: result.groundingSupports ?? [], trace: result.trace });
      reset();
      announce("Research answer ready.");
    });
  }, [waiting, reset]);

  useEffect(() => {
    if (state.status === "done") announce("Research answer ready.");
  }, [state.status]);

  const result: (KernelRunState & { done: boolean }) | null = late
    ? { status: "done", text: late.text, plannedTarget: "cloud", trace: late.trace, rejected: null, jobId: null, sources: late.sources, supports: late.supports, done: true }
    : state.status === "idle"
      ? null
      : { ...state, done: state.status === "done" };
  const withChips = result?.done ? withCitations(result.text, result.sources, result.supports) : (result?.text ?? "");

  return (
    <Page>
      <PageHead title="Research" sub="Answers from the web with sources. Uses the cloud." />

      {deviceOnly && (
        <Alert variant="info" role="status">
          <Info aria-hidden />
          <AlertTitle className="line-clamp-none font-semibold">Research is switched off in this workspace</AlertTitle>
          <AlertDescription className="text-foreground">
            Research searches the web, so it uses the cloud. Your workspace keeps AI on this device. Hints, quizzes and marking still work here.
          </AlertDescription>
        </Alert>
      )}
      {paused && (
        <Alert variant="info" role="status">
          <Info aria-hidden />
          <AlertTitle className="line-clamp-none font-semibold">Research is paused for today</AlertTitle>
          <AlertDescription className="text-foreground">You have used today&apos;s cloud allowance. It is available again tomorrow. On-device tutoring still works.</AlertDescription>
        </Alert>
      )}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          start();
        }}
        className="flex flex-wrap items-end gap-3"
      >
        <div className="min-w-0 flex-1 basis-80 space-y-1">
          <label htmlFor="research-question" className="text-body font-medium">
            Research question
          </label>
          <input
            id="research-question"
            value={question}
            maxLength={600}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="For example: why does venous return set stroke volume?"
            className="h-11 w-full rounded-md border bg-background px-3 text-body"
          />
        </div>
        <Button type="submit" size="lg" disabled={!text || unavailable || working} className="pointer-coarse:h-11 max-[599px]:w-full">
          Research
        </Button>
        {!unavailable && text && (
          <span className="w-full text-caption text-muted-foreground">
            {planned === "queued" ? "You're offline. This will run when you're back online." : <RunHint target="cloud" />}
          </span>
        )}
      </form>

      {stored && topic && (
        <p className="text-caption text-muted-foreground">
          From <Link className="underline underline-offset-2" to={packBase(workspace.id, stored.packId)}>{stored.pack.title}</Link> · {topic}. You can save the answer as a note on this pack.
        </p>
      )}

      {result && (
        <div className="space-y-3">
          <StreamText
            state={{ ...result, text: withChips }}
            onStop={stop}
            onRetry={start}
            onCancel={state.jobId ? () => void cancelQueued(state.jobId!).then(reset) : undefined}
            header={asked ? `Research · ${asked.question}` : undefined}
            actions={
              result.done && stored ? (
                <SaveNote
                  workspaceId={workspace.id}
                  packId={stored.packId}
                  conceptId={conceptId}
                  question={asked?.question ?? text}
                  answer={withChips}
                  sources={result.sources}
                />
              ) : undefined
            }
          />
          {result.done && <Sources sources={result.sources} />}
          {result.done && <p className="text-caption text-muted-foreground">{RESEARCH_CAUTION}</p>}
          {result.done && !stored && result.sources.length > 0 && (
            <p className="text-caption text-muted-foreground">To save an answer as a note, start Research from a concept&apos;s page in a pack.</p>
          )}
        </div>
      )}
    </Page>
  );
}

/** The numbered list the chips in the answer link to. */
export function Sources({ sources }: { sources: readonly GroundingSource[] }) {
  if (sources.length === 0) {
    return <p className="text-body text-muted-foreground">No sources came back for this answer, so treat it with extra care.</p>;
  }
  return (
    <section aria-labelledby="sources-title" className="space-y-2 rounded-lg border bg-card p-4">
      <h2 id="sources-title" className="text-body font-medium">
        Sources
      </h2>
      <ol className="list-decimal space-y-1 pl-6 text-body">
        {sources.map((source, index) => (
          <li key={`${source.uri}-${index}`} id={sourceAnchor(index + 1)} className="scroll-mt-24 pl-1">
            {isWebUri(source.uri) ? (
              <a href={source.uri} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2">
                {sourceLabel(source)}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              sourceLabel(source)
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function SaveNote({
  workspaceId,
  packId,
  conceptId,
  question,
  answer,
  sources,
}: {
  workspaceId: string;
  packId: string;
  conceptId?: string;
  question: string;
  answer: string;
  sources: readonly GroundingSource[];
}) {
  const { user } = useAuth();
  const [status, setStatus] = useState<"idle" | "saved" | "failed">("idle");
  const save = async () => {
    if (!user) return;
    try {
      const list = sources.filter((s) => isWebUri(s.uri)).map((s) => ({ uri: s.uri, label: sourceLabel(s) }));
      // The note keeps the answer with its numbered chips turned back into plain numbers, and the sources as a list.
      const plain = answer.replace(/ \[(\d+)\]\(#source-\d+ "[^"]*"\)/g, " [$1]");
      await notesStore(user.uid).add(newNote({ workspaceId, packId, conceptId, body: researchNoteBody(question, plain, list) }));
      setStatus("saved");
      announce("Saved as a note on this pack.");
    } catch {
      setStatus("failed");
    }
  };
  return (
    <>
      <Button size="sm" variant="secondary" disabled={status === "saved"} onClick={() => void save()} className="pointer-coarse:h-11">
        {status === "saved" ? "Saved as a note" : "Save as a note"}
      </Button>
      {status === "failed" && (
        <span role="alert" className="text-caption text-destructive">
          That could not be saved on this device.
        </span>
      )}
    </>
  );
}
