import { useEffect, useRef, useState } from "react";
import { ShimmerLines, StreamText } from "@/components/fx";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ResultChip } from "@/features/route";
import type { Trace } from "@learning-os/kernel";
import { askSingleTask } from "@/kernel/tutor/tutorTasks";
import type { AskTurn } from "@/kernel/tutor/tutorPrompts";
import { useAnnounceStream } from "@/kernel/live";
import { useKernelRun } from "@/kernel/useKernelRun";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conceptTitle: string;
  /** The selected words, or the concept's explanation. */
  passage: string;
  context: string;
  language: string;
}

interface Answered extends AskTurn {
  trace: Trace;
}

/** "Ask about this" (a side sheet on every study screen): a question with the concept as scope; answered on the device when it can, with its chip. */
export function AskSheet({ open, onOpenChange, conceptTitle, passage, context, language }: Props) {
  const run = useKernelRun();
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const [thread, setThread] = useState<Answered[]>([]);
  const input = useRef<HTMLTextAreaElement>(null);
  const { reset } = run;

  // A new concept is a new conversation.
  useEffect(() => {
    setThread([]);
    reset();
  }, [conceptTitle, reset]);

  // The answer joins the thread when it finishes.
  const { status, text, trace } = run.state;
  useAnnounceStream(status === "preparing" || status === "streaming", "Writing the answer.");
  useEffect(() => {
    if (status === "done" && trace && asked) {
      setThread((t) => [...t, { question: asked, answer: text, trace }]);
      setAsked("");
      reset();
    }
  }, [status, text, trace, asked, reset]);

  const send = () => {
    const q = question.trim();
    if (!q || status === "preparing" || status === "streaming") return;
    setAsked(q);
    setQuestion("");
    void run.run(askSingleTask({ conceptTitle, passage, context, question: q, thread, language }));
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="touch-44 overflow-y-auto" onOpenAutoFocus={(e) => { e.preventDefault(); input.current?.focus(); }}>
        <SheetTitle className="text-h3 font-semibold">Ask about this</SheetTitle>
        <SheetDescription className="text-ink-2">About “{conceptTitle}”. It sees this concept and your selection, nothing else.</SheetDescription>
        {passage !== context && <blockquote className="line-clamp-4 rounded-control border-l-2 border-line bg-surface-2 p-3 text-small text-ink-2">{passage}</blockquote>}
        <div className="flex flex-1 flex-col gap-4">
          {thread.map((turn, i) => (
            <div key={i} className="flex flex-col gap-2">
              <p className="self-end rounded-card bg-ink px-4 py-2.5 text-small text-paper">{turn.question}</p>
              <div className="rounded-card bg-surface-2 p-4 text-small leading-6">
                <Markdown>{turn.answer}</Markdown>
              </div>
              <ResultChip trace={turn.trace} className="self-start" />
            </div>
          ))}
          {asked && (
            <div className="flex flex-col gap-2">
              <p className="self-end rounded-card bg-ink px-4 py-2.5 text-small text-paper">{asked}</p>
              {status === "preparing" && <ShimmerLines lines={3} />}
              {status === "streaming" && (
                <div className="rounded-card bg-surface-2 p-4 text-small leading-6">
                  <StreamText text={text} />
                </div>
              )}
              {status === "failed" && <p className="text-small text-danger">That did not work. Check Device and cloud in the top bar.</p>}
              {status === "queued" && <p className="text-small text-ink-2">Saved for when you are online.</p>}
            </div>
          )}
          {thread.length === 0 && !asked && <p className="text-ink-2">Ask in your own words, for example “why does this work?” or “give me a tiny example”.</p>}
        </div>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <label htmlFor="ask-q" className="sr-only">
            Your question
          </label>
          <textarea
            id="ask-q"
            ref={input}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            rows={3}
            maxLength={600}
            placeholder="Ask a question"
            className="resize-none rounded-control border border-line bg-surface p-3 text-body"
          />
          <Button type="submit" disabled={!question.trim() || status === "preparing" || status === "streaming"}>
            Ask
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
