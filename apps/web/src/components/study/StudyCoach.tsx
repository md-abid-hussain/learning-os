import { useId, useState } from "react";
import { Code2, Cloud } from "lucide-react";
import type { RejectCode } from "@learning-os/kernel";
import { useAuth } from "@/auth/AuthProvider";
import { usePlannedRun } from "@/ai/usePlannedRun";
import { REASON_SHORT } from "@/components/ai/labels";
import { RunBadge, RunHint } from "@/components/ai/RunBadge";
import { Markdown } from "@/components/Markdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { newNote, notesStore } from "@/notes/notes";
import { coachProbeTask, REVISE_QUESTION, traceLines } from "@/study/coach/coach";
import { draftNoteBody, type SaveProposal } from "@/study/coach/tools";
import { useStudyCoach } from "@/study/coach/useStudyCoach";
import { usePack } from "@/pages/pack/PackLayout";

const REJECTED: Record<RejectCode, string> = {
  OFFLINE: "You're offline. The coach needs the cloud, so it will be here when you're back online.",
  CLOUD_LIMIT_REACHED: "Your workspace has used today's cloud allowance.",
  NEEDS_CLOUD_BUT_DEVICE_ONLY: "Your workspace keeps AI on the device, and the coach needs the cloud.",
  NEEDS_LOCAL_MODEL: "The coach needs the cloud, and it isn't available right now.",
  TOO_LARGE_FOR_DEVICE: "The coach needs the cloud, and it isn't available right now.",
};

/**
 * The study coach (MD-362): answers "what should I revise?" with the agent runner. The cloud model decides which tools to
 * call; the tools run in this app (read the pack, read your progress, offer to save a note) and every step is listed as it
 * happens. Saving a note waits for a yes from the learner. The cloud model is the only AI here, and it sees your progress
 * and the pack text the tools return.
 */
export function StudyCoach({ workspaceId, onSaved }: { workspaceId: string; onSaved(): void }) {
  const { pack, stored, state } = usePack();
  const { user } = useAuth();
  const uid = user?.uid;
  const titleId = useId();
  const [question, setQuestion] = useState("");
  const planned = usePlannedRun(coachProbeTask());
  const coach = useStudyCoach({
    pack,
    state,
    save: async (proposal: SaveProposal) => {
      if (!uid) throw new Error("Sign in to save notes.");
      await notesStore(uid).add(newNote({ body: draftNoteBody(proposal), workspaceId, packId: stored.packId, ...(proposal.conceptId ? { conceptId: proposal.conceptId } : {}) }));
      onSaved();
    },
  });
  const { ui } = coach;
  const running = ui.status === "running";
  const blocked = planned === "blocked";
  const lines = traceLines(ui.steps);
  const answer = ui.result?.text.trim() ?? "";
  const lastTrace = ui.result?.traces.at(-1) ?? null;
  const toolCalls = ui.steps.filter((s) => s.type === "tool").length;

  const submit = (text: string) => {
    if (!running && !blocked) void coach.ask(text.trim() || REVISE_QUESTION);
  };

  return (
    <section aria-labelledby={titleId} className="space-y-3 rounded-lg border bg-card p-4 min-[600px]:p-5">
      <div className="space-y-1">
        <h2 id={titleId} className="font-display text-title-s font-semibold">
          Study coach
        </h2>
        <p className="text-body text-muted-foreground">Looks at your progress and this pack, then tells you what to revise next. You see each step it takes.</p>
      </div>

      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit(question);
        }}
      >
        <Input
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder={REVISE_QUESTION}
          aria-label="Ask the study coach"
          maxLength={400}
          disabled={running}
          className="min-w-0 flex-1 basis-60 pointer-coarse:h-11"
        />
        {running ? (
          <Button type="button" variant="secondary" onClick={coach.stop} className="pointer-coarse:h-11">
            Stop
          </Button>
        ) : (
          <Button type="submit" disabled={blocked} className="pointer-coarse:h-11">
            {question.trim() ? "Ask the coach" : REVISE_QUESTION}
          </Button>
        )}
      </form>
      {blocked ? (
        <p className="text-caption text-muted-foreground">{ui.rejected ? REJECTED[ui.rejected] : "The coach needs the cloud, and it isn't available right now."}</p>
      ) : (
        <RunHint target="cloud" />
      )}

      {lines.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-caption font-medium uppercase tracking-wide text-muted-foreground">What the coach did</h3>
          <ol aria-live="polite" className="space-y-1.5">
            {lines.map((line) => (
              <li key={line.key} className="flex items-start gap-2 text-body">
                {line.where === "code" ? <Code2 aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} /> : <Cloud aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />}
                <span className="min-w-0">
                  <span className="font-medium">{line.title}</span>
                  <span className={line.tone === "problem" ? "block text-caption text-destructive" : "block text-caption text-muted-foreground"}>{line.detail}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {ui.proposal && (
        <div role="group" aria-label="Save this note?" className="space-y-3 rounded-md border bg-background p-3">
          <p className="text-body font-medium">The coach would like to save this note to your library. Nothing is saved unless you say yes.</p>
          <div className="space-y-1">
            <p className="font-medium">{ui.proposal.title}</p>
            <Markdown>{ui.proposal.body}</Markdown>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button autoFocus onClick={() => coach.answer(true)} className="pointer-coarse:h-11">
              Save as a draft note
            </Button>
            <Button variant="secondary" onClick={() => coach.answer(false)} className="pointer-coarse:h-11">
              Don't save
            </Button>
          </div>
        </div>
      )}

      {ui.status === "done" && answer && (
        <div className="space-y-2" aria-live="polite">
          <Markdown>{answer}</Markdown>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
            {lastTrace && <RunBadge target={lastTrace.target} reason={REASON_SHORT[lastTrace.reason]} trace={lastTrace} />}
            <span>
              {ui.result!.usage.modelCalls} model {ui.result!.usage.modelCalls === 1 ? "call" : "calls"} · {toolCalls} tool {toolCalls === 1 ? "call" : "calls"}
            </span>
          </p>
        </div>
      )}
      {ui.status === "done" && !answer && <p className="text-body text-muted-foreground">The coach did not write an answer. Try asking again.</p>}
      {ui.result?.status === "max-steps" || ui.result?.status === "max-tokens" ? <p className="text-caption text-muted-foreground">The coach stopped at its limit before it finished. What it wrote so far is above.</p> : null}
      {ui.status === "stopped" && <p className="text-body text-muted-foreground">Stopped.</p>}
      {ui.status === "failed" && (
        <p role="alert" className="text-body text-muted-foreground">
          {ui.rejected ? REJECTED[ui.rejected] : "The coach couldn't answer just now. Try again."}
        </p>
      )}
    </section>
  );
}
