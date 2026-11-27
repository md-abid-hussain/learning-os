import { ArrowUp, ChevronDown, History, Plus, Square, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { MicButton } from "@/features/voice/MicButton";
import { cn } from "@/lib/utils";
import type { AgentController } from "../useAgent";
import { AgentAnswer, LiveAnswer } from "./Answer";

/** The box: text, then the mic beside send. Voice fills the box and never sends by itself. */
export function AskBox({ agent, placeholder, label, autoFocus, children, onSubmit, mic }: { agent: AgentController; placeholder: string; label: string; autoFocus?: boolean; children?: ReactNode; /** Decide in code before the agent (the omnibar's front door). */ onSubmit?: (text: string) => void; /** Start listening at once (the phone bar's mic), and classes for the mic. */ mic?: { autoStart?: boolean; className?: string } }) {
  const [q, setQ] = useState("");
  const submit = () => {
    const text = q.trim();
    if (!text || agent.busy) return;
    setQ("");
    if (onSubmit) onSubmit(text);
    else void agent.ask(text);
  };
  return (
    <form
      className="flex flex-col gap-2 rounded-card border border-line bg-surface p-2 shadow-card focus-within:border-ink-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label className="block">
        <span className="sr-only">{label}</span>
        <textarea
          value={q}
          autoFocus={autoFocus}
          rows={1}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder}
          className="field-sizing-content max-h-48 min-h-10 w-full resize-none bg-transparent px-2 py-2 text-body outline-none placeholder:text-ink-2"
        />
      </label>
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">{children}</div>
        <MicButton label="Speak" autoStart={mic?.autoStart} className={mic?.className} onText={(t) => setQ((prev) => (prev ? `${prev} ${t}` : t))} />
        {agent.busy ? (
          <Button type="button" size="icon" variant="outline" aria-label="Stop" onClick={() => agent.stop()} className="size-10 rounded-full">
            <Square aria-hidden="true" className="size-4" />
          </Button>
        ) : (
          <Button type="submit" size="icon" aria-label="Ask" disabled={!q.trim()} className="size-10 rounded-full">
            <ArrowUp aria-hidden="true" className="size-4" />
          </Button>
        )}
      </div>
    </form>
  );
}

/** The open thread: each question and its answer, then the one being written. */
export function Conversation({ agent, empty }: { agent: AgentController; empty?: ReactNode }) {
  const end = useRef<HTMLDivElement>(null);
  const count = agent.messages.length + (agent.live ? 1 : 0);
  useEffect(() => {
    if (count > 0) end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [count]);
  if (agent.messages.length === 0 && !agent.live) return <>{empty}</>;
  const lastUser = [...agent.messages].reverse().find((m) => m.role === "user");
  return (
    <section aria-label="Conversation" className="flex flex-col gap-5">
      {agent.messages.map((m) =>
        m.role === "user" ? (
          // While the answer to the last question streams, the question shows once, above it.
          agent.live && m.id === lastUser?.id ? null : (
            <p key={m.id} className="self-end rounded-card bg-surface-2 px-4 py-2 text-body">
              {m.text}
            </p>
          )
        ) : (
          <AgentAnswer key={m.id} message={m} onDecide={(p, choice, edited, silent) => agent.decide(m, p, choice, edited, silent)} />
        ),
      )}
      {agent.live && (
        <>
          <p className="self-end rounded-card bg-surface-2 px-4 py-2 text-body">{agent.live.question}</p>
          {agent.live.error ? (
            <div className="flex flex-wrap items-center gap-3 text-small">
              <span className="text-ink-2">{agent.live.error}</span>
              <Button size="sm" variant="outline" onClick={() => void agent.retry()}>
                Retry
              </Button>
              <Button size="sm" variant="ghost" onClick={() => agent.dismissError()}>
                Dismiss
              </Button>
            </div>
          ) : (
            <LiveAnswer steps={agent.live.steps} text={agent.live.text} />
          )}
        </>
      )}
      <div ref={end} />
    </section>
  );
}

/** Saved threads of this screen, collapsed by default. */
export function RecentThreads({ agent, className }: { agent: AgentController; className?: string }) {
  const [open, setOpen] = useState(false);
  if (agent.recent.length === 0) return null;
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div className="flex items-center gap-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex h-8 items-center gap-1.5 rounded-full px-2 -mx-2 text-small text-ink-2 hover:bg-surface-2 hover:text-ink pointer-coarse:h-11">
          <History aria-hidden="true" className="size-3.5" />
          Recent ({agent.recent.length})
          <ChevronDown aria-hidden="true" className={cn("size-3.5 transition-transform", open && "rotate-180")} />
        </button>
        {agent.threadId && (
          <button type="button" onClick={() => agent.newThread()} className="inline-flex h-8 items-center gap-1 rounded-full px-2 text-small text-ink-2 hover:bg-surface-2 hover:text-ink pointer-coarse:h-11">
            <Plus aria-hidden="true" className="size-3.5" />
            New
          </button>
        )}
      </div>
      {open && (
        <ul className="flex flex-col">
          {agent.recent.map((t) => (
            <li key={t.id} className="group flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  agent.open(t.id);
                  setOpen(false);
                }}
                className={cn("min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-left text-small hover:bg-surface-2", t.id === agent.threadId && "bg-surface-2 font-medium")}
              >
                {t.title ?? "Question"}
                <span className="ml-2 text-caption text-ink-2">{when(t.updatedAt)}</span>
              </button>
              <button type="button" aria-label={`Delete “${t.title ?? "Question"}”`} onClick={() => void agent.remove(t.id)} className="grid size-8 place-items-center rounded-full text-ink-2 opacity-0 hover:bg-surface-2 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100">
                <Trash2 aria-hidden="true" className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function when(ms: number): string {
  const d = Date.now() - ms;
  if (d < 60_000) return "just now";
  if (d < 3_600_000) return `${Math.round(d / 60_000)} min ago`;
  if (d < 86_400_000) return `${Math.round(d / 3_600_000)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
