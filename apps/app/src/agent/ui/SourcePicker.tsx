import type { Proposal } from "@learning-os/schema";
import { BookPlus, Check, ExternalLink } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { hostOf, isSearchRedirect } from "../refs";

type SourceProposal = Extract<Proposal, { kind: "source" }>;

/**
 * Several sources the agent found ("find sources about X"): one list to tick, all ticked to start, then Add adds the ticked
 * ones and drops the rest. Each source's outcome is kept with the message like any proposal.
 */
export function SourcePicker({ proposals, onDecide }: { proposals: SourceProposal[]; onDecide: (proposal: Proposal, choice: "approve" | "dismiss", silent: boolean) => Promise<unknown> }) {
  const pending = proposals.filter((p) => p.outcome === "pending");
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(pending.map((p) => p.id)));
  const [working, setWorking] = useState(false);
  const decided = pending.length === 0;

  const apply = async (addTicked: boolean) => {
    setWorking(true);
    try {
      let added = 0;
      for (const p of pending) {
        const add = addTicked && ticked.has(p.id);
        await onDecide(p, add ? "approve" : "dismiss", true);
        if (add) added += 1;
      }
      if (added) toast.success(`Adding ${added === 1 ? "1 source" : `${added} sources`} to your library`);
    } finally {
      setWorking(false);
    }
  };

  return (
    <fieldset className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3">
      <legend className="sr-only">Sources to add</legend>
      <p className="flex items-center gap-2 text-small font-medium">
        <BookPlus aria-hidden="true" className="size-4 text-cloud" />
        {decided ? `${proposals.filter((p) => p.outcome === "approved" || p.outcome === "edited").length} of ${proposals.length} added` : `${proposals.length} sources found`}
      </p>
      <ul className="flex flex-col">
        {proposals.map((p) => {
          const done = p.outcome !== "pending";
          return (
            <li key={p.id} className="flex items-start gap-2.5 rounded-md px-1 py-1.5 hover:bg-surface-2/60">
              {done ? (
                <span className="mt-0.5 grid size-4 shrink-0 place-items-center">{p.outcome === "dismissed" ? null : <Check aria-label="Added" className="size-4 text-device" />}</span>
              ) : (
                <input
                  type="checkbox"
                  id={`pick-${p.id}`}
                  checked={ticked.has(p.id)}
                  onChange={(e) => {
                    const next = new Set(ticked);
                    if (e.target.checked) next.add(p.id);
                    else next.delete(p.id);
                    setTicked(next);
                  }}
                  className="mt-0.5 size-4 shrink-0 accent-[var(--ink)]"
                />
              )}
              <div className={cn("min-w-0 flex-1", done && p.outcome === "dismissed" && "opacity-50")}>
                <label htmlFor={`pick-${p.id}`} className="block text-small font-medium">
                  {p.title}
                </label>
                {p.why && <p className="text-caption text-ink-2">{p.why}</p>}
              </div>
              {p.url ? (
                <a href={p.url} target="_blank" rel="noreferrer noopener" aria-label={`Open ${p.title}`} className="inline-flex shrink-0 items-center gap-1 text-caption text-cloud hover:underline">
                  {isSearchRedirect(p.url) ? "Open" : hostOf(p.url)}
                  <ExternalLink aria-hidden="true" className="size-3" />
                </a>
              ) : (
                <span className="shrink-0 text-caption text-ink-2">Web search</span>
              )}
            </li>
          );
        })}
      </ul>
      {!decided && (
        <div className="flex items-center gap-2">
          <Button size="sm" disabled={working || ticked.size === 0} onClick={() => void apply(true)}>
            Add {ticked.size > 0 ? `(${ticked.size})` : ""}
          </Button>
          <Button size="sm" variant="ghost" disabled={working} onClick={() => void apply(false)}>
            Dismiss
          </Button>
        </div>
      )}
    </fieldset>
  );
}
