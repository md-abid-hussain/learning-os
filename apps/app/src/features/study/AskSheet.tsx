import { useEffect, useRef, useState } from "react";
import { ArrowUp, LoaderCircle } from "lucide-react";
import { StreamText } from "@/components/fx";
import { UserMessage } from "@/agent/ui/Conversation";
import { OffMaterialTag, RouteTag, SheetHead } from "@/agent/ui/parts";
import { liveText, splitGeneral } from "@/agent/general";
import { MicButton } from "@/features/voice/MicButton";
import { Markdown } from "@/components/content/Markdown";
import { Sheet, SheetContent } from "@/components/ui/sheet";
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
      <SheetContent onOpenAutoFocus={(e) => { e.preventDefault(); input.current?.focus(); }}>
        <SheetHead title="Ask about this" description={`About “${conceptTitle}”. It sees only this concept and your selection.`} />
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        {passage !== context && <blockquote className="line-clamp-4 border-l-2 border-line pl-3 text-small text-ink-2">{passage}</blockquote>}
          {thread.map((turn, i) => (
            <div key={i} className="flex flex-col gap-3">
              <UserMessage text={turn.question} compact />
              <Markdown>{splitGeneral(turn.answer).text}</Markdown>
              <div className="flex flex-wrap items-center gap-2">
                <RouteTag target={turn.trace.target} ms={turn.trace.latencyMs} />
                {splitGeneral(turn.answer).general && <OffMaterialTag />}
              </div>
            </div>
          ))}
          {asked && (
            <div className="flex flex-col gap-3">
              <UserMessage text={asked} compact />
              {status === "preparing" && (
                <p className="flex items-center gap-2 text-small text-ink-2">
                  <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" /> Thinking
                </p>
              )}
              {status === "streaming" && (
                <div className="whitespace-pre-wrap text-body leading-6">
                  <StreamText text={liveText(text)} />
                </div>
              )}
              {status === "failed" && <p className="text-small text-danger">That did not work. Check where answers run in the top bar.</p>}
              {status === "queued" && <p className="text-small text-ink-2">Saved for when you are online.</p>}
            </div>
          )}
          {thread.length === 0 && !asked && <p className="text-small text-ink-2">For example “why does this work?” or “give me a tiny example”.</p>}
        </div>
        <form
          className="flex shrink-0 flex-col rounded-[10px] border border-line bg-surface focus-within:border-ink-2"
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
            rows={2}
            maxLength={600}
            placeholder="Ask a question"
            className="resize-none bg-transparent px-3 pt-2.5 pb-1 text-body outline-none placeholder:text-ink-2"
          />
          <div className="flex items-center justify-end gap-2 px-2 pb-2">
            <MicButton label="Speak your question" className="size-8 rounded-[8px] border border-line" field={{ value: question, set: setQuestion }} />
            <button type="submit" aria-label="Ask" disabled={!question.trim() || status === "preparing" || status === "streaming"} className="grid size-8 place-items-center rounded-[8px] bg-ink text-surface disabled:opacity-40">
              <ArrowUp aria-hidden="true" className="size-4" />
            </button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
