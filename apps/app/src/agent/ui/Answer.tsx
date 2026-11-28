import type { AgentRef, Proposal } from "@learning-os/schema";
import { LoaderCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Popover } from "radix-ui";
import { Markdown } from "@/components/content/Markdown";
import { StoredSearchSuggestions } from "@/components/SearchSuggestions";
import { StreamText } from "@/components/fx";
import { hostOf, isSearchRedirect } from "../refs";
import type { StoredMessage } from "../history";
import { ProposalCard } from "./ProposalCard";
import { SourcePicker } from "./SourcePicker";
import { StepTrace } from "./StepTrace";
import { OffMaterialTag, RouteTag, SmallButton } from "./parts";

/**
 * The answer's [P1] and [W2] marks as small numbered links, one number per source (the same number its chip shows): a web
 * mark opens the page, a library mark jumps to the sources under the answer. Marks side by side become "1 3", each number
 * once; a mark naming nothing a tool returned is dropped.
 */
export function linkRefs(text: string, refs: readonly AgentRef[], anchor = "sources"): string {
  const byLabel = new Map(refs.map((r) => [r.label, r]));
  const numbers = numberRefs(refs);
  return text.replace(/\[[PW]\d+\](?:[ \t]*\[[PW]\d+\])*/g, (run: string) => {
    const seen = new Set<number>();
    const links: string[] = [];
    for (const m of run.matchAll(/\[([PW]\d+)\]/g)) {
      const ref = byLabel.get(m[1]!);
      const n = numbers.get(m[1]!);
      if (!ref || n === undefined || seen.has(n)) continue;
      seen.add(n);
      const title = ref.title.replace(/["\\]/g, "'");
      links.push(ref.url ? `[${n}](${ref.url} "${title}")` : `[${n}](#${anchor} "${title}")`);
    }
    return links.join(" ");
  });
}

/** Each cited source's number, in the order of its chip: a library source's passages share one. */
export function numberRefs(refs: readonly AgentRef[]): Map<string, number> {
  const numbers = new Map<string, number>();
  groupRefs(refs).forEach((g, i) => g.refs.forEach((r) => numbers.set(r.label, i + 1)));
  return numbers;
}

/** Library refs of one source share a chip; its popover lists each cited passage. */
export function groupRefs(refs: readonly AgentRef[]): { key: string; refs: AgentRef[] }[] {
  const groups = new Map<string, AgentRef[]>();
  for (const r of refs) {
    const key = r.url ? `w:${r.label}` : `p:${r.sourceId ?? r.title}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups].map(([key, list]) => ({ key, refs: list }));
}

/** The site in ink-2 before the title; a search result link (a redirect) has no site of its own, so its title (the site) stands alone. */
const siteOf = (ref: AgentRef) => (ref.url && !isSearchRedirect(ref.url) ? hostOf(ref.url) : null);

/** Source chips (design §5 Tutor): the number, the site, the title. A library source groups its passages under one chip. */
export function RefChips({ refs, messageId }: { refs: readonly AgentRef[]; messageId: string }) {
  if (refs.length === 0) return null;
  const chip = "inline-flex h-7 max-w-full items-center gap-[7px] rounded-[7px] border border-line bg-surface pl-1.5 pr-2.5 text-caption hover:bg-surface-2";
  const badge = "grid h-4 min-w-4 shrink-0 place-items-center rounded-[4px] bg-surface-2 px-1 text-[10px] font-semibold text-ink-2";
  return (
    <ul id={`sources-${messageId}`} className="flex flex-wrap gap-1.5" aria-label="Sources">
      {groupRefs(refs).map(({ key, refs: group }, i) => {
        const r = group[0]!;
        const number = String(i + 1);
        const site = siteOf(r);
        return (
          <li key={key}>
            {r.url ? (
              <a href={r.url} target="_blank" rel="noreferrer noopener" className={chip}>
                <span className={badge}>{number}</span>
                {site && site !== r.title && <span className="shrink-0 text-ink-2">{site}</span>}
                <span className="truncate">{r.title}</span>
              </a>
            ) : (
              <Popover.Root>
                <Popover.Trigger className={chip} aria-label={`Open the passages from ${r.title}`}>
                  <span className={badge}>{number}</span>
                  <span className="shrink-0 text-ink-2">Your file</span>
                  <span className="truncate">{r.title}</span>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content sideOffset={6} className="z-50 max-h-[360px] max-w-[440px] overflow-y-auto rounded-[12px] border border-line bg-surface p-4 text-small shadow-[0_12px_32px_rgb(16_17_20/0.12),0_1px_3px_rgb(16_17_20/0.08)] data-[state=open]:animate-in data-[state=open]:fade-in-0">
                    <div className="mb-2 font-medium">{r.title}</div>
                    <ol className="flex flex-col gap-2">
                      {group.map((g) => (
                        <li key={g.label} className="flex gap-2">
                          <p className="whitespace-pre-wrap text-ink-2">{g.quote ? `${g.quote}…` : "From your material."}</p>
                        </li>
                      ))}
                    </ol>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Copy the answer's text, without the citation marks. */
export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <SmallButton
      onClick={() => {
        void navigator.clipboard?.writeText(text.replace(/\s?\[[PW]\d+\]/g, "")).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? "Copied" : "Copy"}
    </SmallButton>
  );
}

/**
 * A saved agent answer: the steps as a quiet timeline, the answer, proposal cards, source chips, Google's Search
 * suggestions when the web was used, then a footer (where it ran, Copy, and the screen's own actions).
 */
export function AgentAnswer({ message, onDecide, actions }: { message: StoredMessage; onDecide: (proposal: Proposal, choice: "approve" | "dismiss", edited?: Proposal, silent?: boolean) => Promise<unknown>; /** More footer buttons (the Tutor's Draw this). */ actions?: ReactNode }) {
  const refs = message.refs ?? [];
  const web = refs.some((r) => r.url) || (message.steps ?? []).some((s) => s.tool === "web_search");
  // Several sources ("find sources about X") are one list to tick, not a stack of cards.
  const sources = (message.proposals ?? []).filter((p): p is Extract<Proposal, { kind: "source" }> => p.kind === "source");
  const target = message.trace?.target === "device" ? "device" : "cloud";
  return (
    <article className="flex flex-col gap-3">
      <StepTrace steps={message.steps} />
      {message.text && (
        <div className="min-w-0">
          <Markdown>{linkRefs(message.text, refs, `sources-${message.id}`)}</Markdown>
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
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
        {message.trace && <RouteTag target={target} ms={message.trace.latencyMs} />}
        {message.offMaterial && <OffMaterialTag />}
        {message.text && <CopyButton text={message.text} />}
        {actions}
      </div>
    </article>
  );
}

/** An answer being written: the steps so far and the text streaming in. */
export function LiveAnswer({ steps, text }: { steps: Parameters<typeof StepTrace>[0]["live"]; text: string }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <StepTrace live={steps} />
      {text ? (
        <div className="whitespace-pre-wrap text-body leading-6">
          <StreamText text={text.replace(/\[[PW]\d+\]/g, "")} />
        </div>
      ) : (
        (steps?.length ?? 0) === 0 && (
          <p className="flex items-center gap-2 text-small text-ink-2">
            <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" /> Thinking
          </p>
        )
      )}
    </div>
  );
}
