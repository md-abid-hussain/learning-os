import type { Proposal } from "@learning-os/schema";
import { BookPlus, Check, GraduationCap, Hammer, NotebookPen, X } from "lucide-react";
import { useState } from "react";
import { hostOf, isSearchRedirect } from "../refs";

const ICON = { source: BookPlus, note: NotebookPen, course: GraduationCap, build: Hammer } as const;
const APPROVE = { source: "Add", note: "Save note", course: "Open draft", build: "Build" } as const;
const DONE: Record<Proposal["kind"], string> = { source: "Added", note: "Saved", course: "Opened", build: "Building" };

/**
 * A card for something the agent proposed (plan 3.2: the agent proposes, you approve). Design §5: the title, one line, then
 * Dismiss, Edit and the main action. The choice is kept with the message.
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
  const editable = proposal.kind === "note" || proposal.kind === "course";

  return (
    <div className="rounded-[12px] border border-line bg-surface">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-surface-2 text-ink-2">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-[1_1_240px]">
          {editing && editable ? (
            <label className="block">
              <span className="sr-only">Title</span>
              <input value={draft.kind === "note" || draft.kind === "course" ? draft.title : ""} onChange={(e) => setDraft({ ...draft, title: e.target.value } as Proposal)} className="h-8 w-full rounded-[8px] border border-line bg-surface px-2 text-body font-medium" />
            </label>
          ) : (
            <p className="truncate text-body font-medium">{titleOf(proposal)}</p>
          )}
          <Detail proposal={editing ? draft : proposal} editing={editing} onChange={setDraft} />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {decided ? (
            <span className="inline-flex h-7 items-center gap-1.5 text-caption text-ink-2">
              {proposal.outcome === "dismissed" ? <X aria-hidden="true" className="size-3.5" /> : <Check aria-hidden="true" className="size-3.5 text-success" />}
              {proposal.outcome === "dismissed" ? "Dismissed" : proposal.outcome === "edited" ? `${DONE[proposal.kind]}, edited` : DONE[proposal.kind]}
            </span>
          ) : (
            <>
              <button type="button" disabled={working} onClick={() => void decide("dismiss")} className="h-8 rounded-[8px] px-3 text-small font-medium text-ink-2 hover:bg-surface-2 hover:text-ink disabled:opacity-50">
                Dismiss
              </button>
              {editable && !editing && (
                <button type="button" disabled={working} onClick={() => setEditing(true)} className="h-8 rounded-[8px] border border-line bg-surface px-3 text-small font-medium hover:bg-surface-2 disabled:opacity-50">
                  Edit
                </button>
              )}
              <button type="button" disabled={working} onClick={() => void decide("approve")} className="h-8 rounded-[8px] bg-ink px-3 text-small font-medium text-surface hover:bg-ink/90 disabled:opacity-50">
                {APPROVE[proposal.kind]}
              </button>
            </>
          )}
        </div>
      </div>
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
        <p className="mt-0.5 truncate text-caption text-ink-2">
          {p.url ? (
            <a href={p.url} target="_blank" rel="noreferrer noopener" className="hover:text-ink hover:underline">
              {isSearchRedirect(p.url) ? "Web page" : hostOf(p.url)}
            </a>
          ) : (
            <span>Web search: {p.query}</span>
          )}
          {p.why && <span>, {p.why}</span>}
        </p>
      );
    case "note":
      return editing ? (
        <label className="mt-2 block">
          <span className="sr-only">Note</span>
          <textarea value={p.markdown} onChange={(e) => onChange({ ...p, markdown: e.target.value })} rows={10} className="w-full rounded-[8px] border border-line bg-surface p-2 text-small leading-5" />
        </label>
      ) : (
        <p className="mt-0.5 line-clamp-2 text-caption text-ink-2">{p.markdown.replace(/\s?\[[PW]\d+\]/g, "").replace(/[#*_`>]/g, "").slice(0, 300)}</p>
      );
    case "course":
      return (
        <p className="mt-0.5 truncate text-caption text-ink-2">
          {p.level}, {p.units.length} units, {p.units.reduce((n, u) => n + u.topics.length, 0)} topics: {p.units.map((u) => u.title).join(", ")}
        </p>
      );
    case "build":
      return <p className="mt-0.5 truncate text-caption text-ink-2">{p.unitTitles.join(", ")}</p>;
  }
}
