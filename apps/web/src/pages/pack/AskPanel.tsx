import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Cloud, X } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { cancelQueued, getKernel } from "@/ai/runtime";
import { announce } from "@/lib/live";
import { planAsk, type AskTaskInput } from "@/ai/tutorTasks";
import type { AskTurn } from "@/ai/tutorPrompts";
import { useKernelRun } from "@/ai/useKernelRun";
import { usePlannedRun } from "@/ai/usePlannedRun";
import { RunHint } from "@/components/ai/RunBadge";
import { StreamText } from "@/components/ai/StreamText";
import { Button } from "@/components/ui/button";
import { newNote, notesStore, passageNoteBody } from "@/notes/notes";
import { usePolicy } from "@/workspace/policyStore";
import { usePack } from "./PackLayout";

/** One question about a passage. `answer` is undefined while it runs, null when it did not finish. */
export interface AskEntry {
  id: string;
  question: string;
  input: AskTaskInput;
  answer?: string | null;
}

/** The questions asked about one selected passage. A new passage starts a new thread; there is no free chat. */
export interface AskThread {
  id: string;
  passage: string;
  entries: AskEntry[];
}

export type AskBase = Omit<AskTaskInput, "question" | "thread" | "passage">;

let counter = 0;
const nextId = () => `ask-${++counter}`;

/** The questions on the page. Kept for the visit to one concept, in memory: they are not saved unless the learner saves an answer to notes. */
export function useAskThreads() {
  const [threads, setThreads] = useState<AskThread[]>([]);

  /** A selection starts a thread. Asking again about the same words reopens that thread instead of making a second one. */
  const startThread = useCallback((passage: string) => {
    setThreads((all) => (all.at(-1)?.passage === passage ? all : [...all, { id: nextId(), passage, entries: [] }]));
  }, []);

  /** Adds a question to the newest thread. Its context is the thread's answered questions before it. */
  const ask = useCallback((question: string, base: AskBase) => {
    setThreads((all) => {
      const last = all.at(-1);
      if (!last) return all;
      const thread: AskTurn[] = last.entries.flatMap((e) => (e.answer ? [{ question: e.question, answer: e.answer }] : []));
      const entry: AskEntry = { id: nextId(), question, input: { ...base, passage: last.passage, question, thread } };
      return [...all.slice(0, -1), { ...last, entries: [...last.entries, entry] }];
    });
  }, []);

  const settle = useCallback((entryId: string, answer: string | null) => {
    setThreads((all) => all.map((t) => ({ ...t, entries: t.entries.map((e) => (e.id === entryId ? { ...e, answer } : e)) })));
  }, []);

  const reset = useCallback(() => setThreads([]), []);
  return { threads, startThread, ask, settle, reset };
}

interface AskPanelProps {
  threads: AskThread[];
  onAsk(question: string): void;
  onSettle(entryId: string, answer: string | null): void;
  onClose(): void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}

/**
 * Questions on this page (S6.2). Every question belongs to a passage the learner selected. The first answer runs where the
 * Kernel's policy puts it (on the device when it is ready, and when offline); a follow-up rides along on the device while
 * the thread is short and goes to the cloud as a conversation when it has outgrown the device.
 */
export function AskPanel({ threads, onAsk, onSettle, onClose, inputRef }: AskPanelProps) {
  const titleId = useId();
  const [text, setText] = useState("");
  const last = threads.at(-1);
  const busy = (last?.entries.length ?? 0) > 0 && last?.entries.at(-1)?.answer === undefined;
  const disabled = !last || busy;

  const submit = () => {
    const question = text.trim();
    if (!question || disabled) return;
    onAsk(question);
    setText("");
  };

  return (
    <aside aria-labelledby={titleId} className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={titleId} className="text-body font-medium">
            Questions on this page
          </h2>
          <p className="text-caption text-muted-foreground">Answered from this pack</p>
        </div>
        <Button type="button" size="sm" variant="ghost" onClick={onClose} className="pointer-coarse:h-11">
          <X aria-hidden />
          Close
        </Button>
      </div>

      <div role="log" aria-live="polite" aria-label="Questions and answers" className="space-y-4">
        {threads.length === 0 && <p className="text-body text-muted-foreground">Select a passage, then choose Ask about this.</p>}
        {threads.map((thread) => (
          <ThreadView key={thread.id} thread={thread} onSettle={onSettle} />
        ))}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex items-end gap-2"
      >
        <textarea
          ref={inputRef}
          value={text}
          rows={2}
          disabled={disabled}
          aria-label="Ask a follow-up about this passage"
          placeholder="Ask a follow-up about this passage"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          className="min-h-11 flex-1 resize-y rounded-md border bg-background px-3 py-2 text-body disabled:opacity-60"
        />
        <Button type="submit" disabled={disabled || !text.trim()} className="pointer-coarse:h-11">
          Ask
        </Button>
      </form>
    </aside>
  );
}

function ThreadView({ thread, onSettle }: { thread: AskThread; onSettle(entryId: string, answer: string | null): void }) {
  return (
    <section className="space-y-3">
      <blockquote className="border-l-2 pl-3 text-body text-muted-foreground">
        <span className="sr-only">Passage: </span>
        {thread.passage.length > 240 ? `${thread.passage.slice(0, 240)}…` : thread.passage}
      </blockquote>
      {thread.entries.map((entry) => (
        <AskCard key={entry.id} entry={entry} passage={thread.passage} onSettle={onSettle} />
      ))}
    </section>
  );
}

/** One question and its answer. It starts its run when it first appears, and every run goes through the Kernel. */
function AskCard({ entry, passage, onSettle }: { entry: AskEntry; passage: string; onSettle(entryId: string, answer: string | null): void }) {
  const { state, run, stop, reset } = useKernelRun();
  const { workspaceId, stored } = usePack();
  const { user } = useAuth();
  const policy = usePolicy();
  const [saved, setSaved] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const input = entry.input;

  const start = useCallback(
    (cloud: boolean) => {
      const kernel = getKernel();
      if (!kernel) return;
      void run(planAsk(kernel, input, { cloud }).task);
    },
    [run, input],
  );
  // The question runs once, when its card appears. The entry's input never changes after that.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    start(false);
  }, [start]);

  // What the thread carries into the next question: this answer, or nothing when the run did not finish.
  useEffect(() => {
    if (state.status === "done") {
      onSettle(entry.id, state.text);
      announce(state.trace?.target === "device" ? "Answered on this device." : "Answered by the cloud.");
    } else if (state.status === "failed" || state.status === "interrupted") onSettle(entry.id, null);
  }, [state.status, state.text, state.trace, entry.id, onSettle]);

  // Where "Ask the cloud for more" would run: shown only when it really would use the cloud.
  const cloudTask = useMemo(() => {
    const kernel = getKernel();
    return kernel ? planAsk(kernel, input, { cloud: true }).task : null;
  }, [input]);
  const cloudPlan = usePlannedRun(cloudTask);

  const save = async () => {
    if (!user) return;
    try {
      await notesStore(user.uid).add(
        newNote({ workspaceId, packId: stored.packId, anchor: passage.slice(0, 500), body: passageNoteBody(passage, entry.question, state.text) }),
      );
      setSaved(true);
      setSaveFailed(false);
      announce("Saved to notes.");
    } catch {
      setSaveFailed(true);
    }
  };

  const fromDevice = state.status === "done" && state.trace?.target === "device";
  return (
    <div className="space-y-2 rounded-md border bg-background p-3">
      <h3 className="text-body font-medium">
        <span className="sr-only">You asked: </span>
        {entry.question}
      </h3>
      <StreamText
        state={state}
        onStop={stop}
        onRetry={() => start(false)}
        onUseCloud={cloudPlan === "cloud" ? () => start(true) : undefined}
        onCancel={state.jobId ? () => void cancelQueued(state.jobId!).then(reset) : undefined}
        className="border-0 bg-transparent p-0"
        actions={
          <>
            <Button size="sm" variant="ghost" disabled={saved} onClick={() => void save()} className="pointer-coarse:h-11">
              {saved ? "Saved to notes" : "Save to notes"}
            </Button>
            {fromDevice && cloudPlan === "cloud" && (
              <>
                <Button size="sm" variant="secondary" onClick={() => start(true)} className="pointer-coarse:h-11">
                  <Cloud aria-hidden />
                  Ask the cloud for more
                </Button>
                <RunHint target="cloud" />
              </>
            )}
          </>
        }
      />
      {saveFailed && (
        <p role="alert" className="text-caption text-destructive">
          That could not be saved on this device.
        </p>
      )}
      {fromDevice && policy.limitReached && <p className="text-caption text-muted-foreground">Cloud answers are paused for today. On-device answers still work.</p>}
    </div>
  );
}
