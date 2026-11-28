import type { Proposal } from "@learning-os/schema";
import { BookPlus, Check, GraduationCap, Hammer, NotebookPen, X } from "lucide-react";
import { useState } from "react";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { hostOf, isSearchRedirect } from "../refs";

const ICON = { source: BookPlus, note: NotebookPen, course: GraduationCap, build: Hammer } as const;
const APPROVE = { source: "Add", note: "Save note", course: "Open draft", build: "Build" } as const;
const DONE: Record<Proposal["kind"], string> = { source: "Added", note: "Saved", course: "Opened", build: "Building" };

/**
 * A card for something the agent proposed (plan 3.2: the agent proposes, you approve). Approve does it, Edit changes it first
 * (notes and course titles), Dismiss drops it. The choice is kept with the message.
 */
export function ProposalCard({ proposal, onDecide }: { proposal: Proposal; onDecide: (choice: "approve" | "dismiss", edited?: Proposal) => Promise<unknown> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(proposal);
  const [working, setWorking] = useState(false);
  const Icon = ICON[proposal.kind];
  const decided = proposal.outcome !== "pending";
  const decide = async (choice: "approve" | "dismiss") => {
    setWorking(true);
    try {
      const changed = editing && JSON.stringify(draft) !== JSON.stringify(proposal);
      await onDecide(choice, changed ? draft : undefined);
      setEditing(false);
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className={cn("flex flex-col gap-2 rounded-card border border-line bg-surface p-3", decided && "bg-surface-2/60")}>
      <div className="flex items-start gap-2.5">
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-cloud" />
        <div className="min-w-0 flex-1">
          {editing && (proposal.kind === "note" || proposal.kind === "course") ? (
            <label className="block">
              <span className="sr-only">Title</span>
              <input value={draft.kind === "note" || draft.kind === "course" ? draft.title : ""} onChange={(e) => setDraft({ ...draft, title: e.target.value } as Proposal)} className="h-9 w-full rounded-md border border-line bg-surface px-2 text-small font-medium" />
            </label>
          ) : (
            <p className="text-small font-medium">{titleOf(proposal)}</p>
          )}
          <Detail proposal={editing ? draft : proposal} editing={editing} onChange={setDraft} />
        </div>
      </div>
      {decided ? (
        <p className="flex items-center gap-1.5 text-caption text-ink-2">
          {proposal.outcome === "dismissed" ? <X aria-hidden="true" className="size-3.5" /> : <Check aria-hidden="true" className="size-3.5 text-device" />}
          {proposal.outcome === "dismissed" ? "Dismissed" : proposal.outcome === "edited" ? `${DONE[proposal.kind]} (edited)` : DONE[proposal.kind]}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={working} onClick={() => void decide("approve")}>
            {APPROVE[proposal.kind]}
          </Button>
          {(proposal.kind === "note" || proposal.kind === "course") && !editing && (
            <Button size="sm" variant="outline" disabled={working} onClick={() => setEditing(true)}>
              Edit
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={working} onClick={() => void decide("dismiss")}>
            Dismiss
          </Button>
        </div>
      )}
    </div>
  );
}

function titleOf(p: Proposal): string {
  switch (p.kind) {
    case "source":
      return p.title;
    case "note":
      return p.title;
    case "course":
      return p.title;
    case "build":
      return `Build ${p.unitIds.length === 1 ? "1 unit" : `${p.unitIds.length} units`} of ${p.courseTitle}`;
  }
}

function Detail({ proposal: p, editing, onChange }: { proposal: Proposal; editing: boolean; onChange: (p: Proposal) => void }) {
  switch (p.kind) {
    case "source":
      return (
        <div className="mt-0.5 flex flex-col gap-0.5 text-caption text-ink-2">
          {p.url ? (
            <a href={p.url} target="_blank" rel="noreferrer noopener" className="truncate text-cloud hover:underline">
              {isSearchRedirect(p.url) ? "Open page" : hostOf(p.url)}
            </a>
          ) : (
            <span>Web search: {p.query}</span>
          )}
          {p.why && <span>{p.why}</span>}
        </div>
      );
    case "note":
      return editing ? (
        <label className="mt-2 block">
          <span className="sr-only">Note</span>
          <textarea value={p.markdown} onChange={(e) => onChange({ ...p, markdown: e.target.value })} rows={10} className="w-full rounded-md border border-line bg-surface p-2 text-small leading-6" />
        </label>
      ) : (
        <div className="mt-1 max-h-64 overflow-y-auto text-small text-ink-2">
          <Markdown>{p.markdown.replace(/\s?\[[PW]\d+\]/g, "")}</Markdown>
        </div>
      );
    case "course":
      return (
        <div className="mt-1 text-caption text-ink-2">
          <p className="flex flex-wrap gap-x-3">
            <span>{p.level}</span>
            <span>{p.units.length} units</span>
            <span>{p.units.reduce((n, u) => n + u.topics.length, 0)} topics</span>
          </p>
          <ol className="mt-1 list-decimal pl-5">
            {p.units.slice(0, 12).map((u, i) => (
              <li key={i}>{u.title}</li>
            ))}
          </ol>
        </div>
      );
    case "build":
      return <p className="mt-0.5 text-caption text-ink-2">{p.unitTitles.join(", ")}</p>;
  }
}
