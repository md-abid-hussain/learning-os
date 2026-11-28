import { ArrowUp, ChevronDown, History, Plus, Search, Square, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MicButton } from "@/features/voice/MicButton";
import { cn } from "@/lib/utils";
import type { AgentController } from "../useAgent";
import { AgentAnswer, LiveAnswer } from "./Answer";
import { IconButton, Panel, SectionHeading } from "./parts";

/** Text to put in the box from outside (Find sources), with a key so the same text can be put in twice. */
export interface Prefill {
  text: string;
  key: number;
}

/**
 * The ask box (design §4 Inputs): a 10 px rounded box, the text area, then the left-hand controls, the mic beside send.
 * Voice fills the box and never sends by itself.
 */
export function AskBox({
  agent,
  placeholder,
  label,
  autoFocus,
  children,
  onSubmit,
  mic,
  rows = 1,
  prefill,
  hint,
  layout = "stacked",
}: {
  agent: AgentController;
  placeholder: string;
  label: string;
  autoFocus?: boolean;
  /** Controls on the left of the bottom row (a scope menu, attach). */
  children?: ReactNode;
  /** Decide in code before the agent (the omnibar's front door). */
  onSubmit?: (text: string) => void;
  /** Start listening at once (the phone bar's mic), and classes for the mic. */
  mic?: { autoStart?: boolean; className?: string };
  rows?: number;
  prefill?: Prefill;
  /** A short line before the mic ("Uses your library and the web"). */
  hint?: string;
  /** "inline": one 44 px row with a search icon (Library, the Tutor's composer); "stacked": text area above the controls. */
  layout?: "stacked" | "inline";
}) {
  const [q, setQ] = useState("");
  const box = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  useEffect(() => {
    if (!prefill) return;
    setQ(prefill.text);
    box.current?.focus();
  }, [prefill]);
  const submit = () => {
    const text = q.trim();
    if (!text || agent.busy) return;
    setQ("");
    if (onSubmit) onSubmit(text);
    else void agent.ask(text);
  };
  const send = agent.busy ? (
    <button type="button" aria-label="Stop" onClick={() => agent.stop()} className="grid size-[30px] shrink-0 place-items-center rounded-[7px] border border-line bg-surface text-ink hover:bg-surface-2">
      <Square aria-hidden="true" className="size-3.5" />
    </button>
  ) : (
    <button type="submit" aria-label="Send" disabled={!q.trim()} className="grid size-[30px] shrink-0 place-items-center rounded-[7px] bg-ink text-surface disabled:opacity-40">
      <ArrowUp aria-hidden="true" className="size-[15px]" />
    </button>
  );
  if (layout === "inline") {
    return (
      <form
        className="flex h-11 items-center gap-2 rounded-[10px] border border-line bg-surface pl-3.5 pr-1.5 shadow-[0_1px_2px_rgb(16_17_20/0.05)] focus-within:border-ink-2 dark:shadow-none"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Search aria-hidden="true" className="size-4 shrink-0 text-ink-2" strokeWidth={1.75} />
        <label className="min-w-0 flex-1">
          <span className="sr-only">{label}</span>
          <input ref={box} value={q} autoFocus={autoFocus} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="h-10 w-full bg-transparent text-body outline-none placeholder:text-ink-2" />
        </label>
        {children}
        <MicButton label="Speak" autoStart={mic?.autoStart} className={cn("size-[30px] shrink-0 rounded-[7px] border border-line", mic?.className)} field={{ value: q, set: setQ }} />
        {send}
      </form>
    );
  }
  return (
    <form
      className="flex flex-col rounded-[10px] border border-line bg-surface focus-within:border-ink-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label className="block">
        <span className="sr-only">{label}</span>
        <textarea
          ref={box}
          value={q}
          autoFocus={autoFocus}
          rows={rows}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder}
          className="field-sizing-content block max-h-48 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-body outline-none placeholder:text-ink-2"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2 px-2 pb-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">{children}</div>
        {hint && <span className="text-caption text-ink-2 max-[900px]:hidden">{hint}</span>}
        <MicButton label="Speak" autoStart={mic?.autoStart} className={cn("size-8 rounded-[8px] border border-line", mic?.className)} field={{ value: q, set: setQ }} />
        {agent.busy ? (
          <button type="button" aria-label="Stop" onClick={() => agent.stop()} className="grid size-8 shrink-0 place-items-center rounded-[8px] border border-line bg-surface text-ink hover:bg-surface-2">
            <Square aria-hidden="true" className="size-3.5" />
          </button>
        ) : (
          <button type="submit" aria-label="Send" disabled={!q.trim()} className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-ink text-surface disabled:opacity-40">
            <ArrowUp aria-hidden="true" className="size-4" />
          </button>
        )}
      </div>
    </form>
  );
}

/** The learner's own message: right-aligned on `surface-2`. `compact` in a dialog or a sheet. */
export function UserMessage({ text, compact = false }: { text: string; compact?: boolean }) {
  return <p className={cn("self-end whitespace-pre-wrap bg-surface-2 text-body", compact ? "max-w-[85%] rounded-[10px] px-3 py-2" : "max-w-[min(560px,90%)] rounded-[12px] px-3.5 py-2.5 leading-[21px]")}>{text}</p>;
}

/** The open thread: each question and its answer, then the one being written. */
export function Conversation({ agent, empty, className, compact = false }: { agent: AgentController; empty?: ReactNode; className?: string; /** Smaller message bubbles (in a dialog). */ compact?: boolean }) {
  const end = useRef<HTMLDivElement>(null);
  const count = agent.messages.length + (agent.live ? 1 : 0);
  useEffect(() => {
    if (count > 0) end.current?.scrollIntoView({ block: "nearest" });
  }, [count]);
  if (agent.messages.length === 0 && !agent.live) return <>{empty}</>;
  const lastUser = [...agent.messages].reverse().find((m) => m.role === "user");
  return (
    <section aria-label="Conversation" className={cn("flex flex-col gap-4", className)}>
      {agent.messages.map((m) =>
        m.role === "user" ? (
          // While the answer to the last question streams, the question shows once, above it.
          agent.live && m.id === lastUser?.id ? null : <UserMessage key={m.id} text={m.text} compact={compact} />
        ) : (
          <AgentAnswer key={m.id} message={m} onDecide={(p, choice, edited, silent) => agent.decide(m, p, choice, edited, silent)} />
        ),
      )}
      {agent.live && (
        <>
          <UserMessage text={agent.live.question} compact={compact} />
          {agent.live.error ? (
            <div className="flex flex-wrap items-center gap-2 text-small">
              <span className="text-ink-2">{agent.live.error}</span>
              <button type="button" onClick={() => void agent.retry()} className="h-7 rounded-[8px] border border-line px-2.5 text-caption font-medium hover:bg-surface-2">
                Retry
              </button>
              <button type="button" onClick={() => agent.dismissError()} className="h-7 rounded-[8px] px-2.5 text-caption font-medium text-ink-2 hover:bg-surface-2">
                Dismiss
              </button>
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

/** Saved threads of this screen as a panel of rows ("Recent questions"), for a side column. */
export function RecentPanel({ agent, limit = 8, className }: { agent: AgentController; limit?: number; className?: string }) {
  return (
    <section aria-label="Recent questions" className={className}>
      <SectionHeading
        action={
          agent.threadId ? (
            <button type="button" onClick={() => agent.newThread()} className="inline-flex h-7 items-center gap-1 rounded-[8px] px-2 text-caption font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
              <Plus aria-hidden="true" className="size-3.5" /> New
            </button>
          ) : undefined
        }
      >
        Recent questions
      </SectionHeading>
      {agent.recent.length === 0 ? (
        <p className="text-small text-ink-2">Questions you ask here are kept here.</p>
      ) : (
        <Panel className="py-1">
          {agent.recent.slice(0, limit).map((t) => (
            <div key={t.id} className={cn("group flex items-center gap-1 pr-1.5 hover:bg-surface-2", t.id === agent.threadId && "bg-surface-2")}>
              <button type="button" onClick={() => agent.open(t.id)} className="flex min-w-0 flex-1 flex-col gap-0.5 py-[9px] pl-3.5 text-left">
                <span className="truncate text-small">{t.title ?? "Question"}</span>
                <span className="text-caption text-ink-2">{when(t.updatedAt)}</span>
              </button>
              <IconButton label={`Delete “${t.title ?? "Question"}”`} onClick={() => void agent.remove(t.id)} className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                <Trash2 aria-hidden="true" className="size-3.5" />
              </IconButton>
            </div>
          ))}
        </Panel>
      )}
    </section>
  );
}

/** Saved threads, collapsed behind one line (for a dialog where there is no side column). */
export function RecentThreads({ agent, className }: { agent: AgentController; className?: string }) {
  const [open, setOpen] = useState(false);
  if (agent.recent.length === 0) return null;
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div className="flex items-center gap-1">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2 text-caption font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
          <History aria-hidden="true" className="size-3.5" />
          Recent ({agent.recent.length})
          <ChevronDown aria-hidden="true" className={cn("size-3.5", open && "rotate-180")} />
        </button>
        {agent.threadId && (
          <button type="button" onClick={() => agent.newThread()} className="inline-flex h-7 items-center gap-1 rounded-[8px] px-2 text-caption font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
            <Plus aria-hidden="true" className="size-3.5" />
            New
          </button>
        )}
      </div>
      {open && (
        <Panel className="divide-y divide-line">
          {agent.recent.map((t) => (
            <div key={t.id} className={cn("group flex items-center gap-1 pr-2", t.id === agent.threadId && "bg-surface-2")}>
              <button
                type="button"
                onClick={() => {
                  agent.open(t.id);
                  setOpen(false);
                }}
                className="flex min-w-0 flex-1 items-baseline gap-3 px-3 py-2 text-left"
              >
                <span className="min-w-0 flex-1 truncate text-small">{t.title ?? "Question"}</span>
                <span className="shrink-0 text-caption text-ink-2">{when(t.updatedAt)}</span>
              </button>
              <IconButton label={`Delete “${t.title ?? "Question"}”`} onClick={() => void agent.remove(t.id)} className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                <Trash2 aria-hidden="true" className="size-3.5" />
              </IconButton>
            </div>
          ))}
        </Panel>
      )}
    </div>
  );
}

function when(ms: number): string {
  const d = Date.now() - ms;
  if (d < 60_000) return "Just now";
  if (d < 3_600_000) return `${Math.round(d / 60_000)} min ago`;
  if (d < 86_400_000) return `${Math.round(d / 3_600_000)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
