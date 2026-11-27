import type { AgentRef, Proposal } from "@learning-os/schema";
import { Globe, Library } from "lucide-react";
import { Popover } from "radix-ui";
import { Markdown } from "@/components/content/Markdown";
import { StoredSearchSuggestions } from "@/components/SearchSuggestions";
import { StreamText } from "@/components/fx";
import { hostOf } from "../refs";
import type { StoredMessage } from "../history";
import { ProposalCard } from "./ProposalCard";
import { SourcePicker } from "./SourcePicker";
import { StepTrace } from "./StepTrace";

/** The answer's [P1] and [W2] marks as small in-text links: a web mark opens the page, a library mark jumps to its chip. */
export function linkRefs(text: string, refs: readonly AgentRef[]): string {
  const byLabel = new Map(refs.map((r) => [r.label, r]));
  return text.replace(/\[([PW]\d+)\]/g, (_m, label: string) => {
    const ref = byLabel.get(label);
    if (!ref) return "";
    const title = ref.title.replace(/["\\]/g, "'");
    return ref.url ? `[${label}](${ref.url} "${title}")` : `[${label}](#source-${label} "${title}")`;
  });
}

export function RefChips({ refs, messageId }: { refs: readonly AgentRef[]; messageId: string }) {
  if (refs.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Sources">
      {refs.map((r) => (
        <li key={r.label} id={`source-${r.label}`}>
          {r.url ? (
            <a href={r.url} target="_blank" rel="noreferrer noopener" className="inline-flex h-8 max-w-[260px] items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-caption hover:bg-surface-2 pointer-coarse:h-11">
              <Globe aria-hidden="true" className="size-3.5 shrink-0 text-cloud" />
              <span className="font-mono">{r.label}</span>
              <span className="truncate">{r.title || hostOf(r.url)}</span>
            </a>
          ) : (
            <Popover.Root>
              <Popover.Trigger className="inline-flex h-8 max-w-[260px] items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-caption hover:bg-surface-2 pointer-coarse:h-11" aria-label={`Open the passage from ${r.title}`}>
                <Library aria-hidden="true" className="size-3.5 shrink-0 text-device" />
                <span className="font-mono">{r.label}</span>
                <span className="truncate">{r.title}</span>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content sideOffset={8} className="z-50 max-w-[420px] rounded-card border border-line bg-surface p-4 text-small shadow-float" key={`${messageId}-${r.label}`}>
                  <div className="mb-1 font-medium">{r.title}</div>
                  <p className="whitespace-pre-wrap text-ink-2">{r.quote ? `${r.quote}…` : "From your material."}</p>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          )}
        </li>
      ))}
    </ul>
  );
}

/** A saved agent answer: text with citations, Google's Search suggestions when the web was used, proposal cards, and the steps. */
export function AgentAnswer({ message, onDecide }: { message: StoredMessage; onDecide: (proposal: Proposal, choice: "approve" | "dismiss", edited?: Proposal, silent?: boolean) => Promise<unknown> }) {
  const refs = message.refs ?? [];
  const web = refs.some((r) => r.url) || (message.steps ?? []).some((s) => s.tool === "web_search");
  // Several sources ("find sources about X") are one list to tick, not a stack of cards.
  const sources = (message.proposals ?? []).filter((p): p is Extract<Proposal, { kind: "source" }> => p.kind === "source");
  return (
    <div className="flex flex-col gap-3">
      {message.text && (
        <div className="text-body leading-7">
          <Markdown>{linkRefs(message.text, refs)}</Markdown>
        </div>
      )}
      {(message.proposals ?? []).length > 0 && (
        <div className="flex flex-col gap-2">
          {sources.length >= 2 && <SourcePicker proposals={sources} onDecide={(p, choice, silent) => onDecide(p, choice, undefined, silent)} />}
          {(message.proposals ?? [])
            .filter((p) => sources.length < 2 || p.kind !== "source")
            .map((p) => (
              <ProposalCard key={p.id} proposal={p} onDecide={(choice, edited) => onDecide(p, choice, edited)} />
            ))}
        </div>
      )}
      <RefChips refs={refs} messageId={message.id} />
      {web && <StoredSearchSuggestions id={message.id} className="h-14 w-full max-w-md border-0" />}
      <StepTrace steps={message.steps} latencyMs={message.trace?.latencyMs} />
    </div>
  );
}

/** An answer being written: the steps so far and the text streaming in. */
export function LiveAnswer({ steps, text }: { steps: Parameters<typeof StepTrace>[0]["live"]; text: string }) {
  return (
    <div className="flex flex-col gap-3">
      <StepTrace live={steps} />
      {text ? (
        <div className="whitespace-pre-wrap text-body leading-7">
          <StreamText text={text.replace(/\[[PW]\d+\]/g, "")} />
        </div>
      ) : (
        (steps?.length ?? 0) === 0 && <p className="text-small text-ink-2">Thinking…</p>
      )}
    </div>
  );
}
