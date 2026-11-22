import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { Plus } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Markdown } from "@/components/Markdown";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { announce } from "@/lib/live";
import { useTitle } from "@/lib/useTitle";
import { RunBadge } from "@/components/ai/RunBadge";
import { notesStore, newNote, type LocalNote } from "@/notes/notes";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { learnPath } from "@/study/paths";
import { useWorkspaceStudy } from "@/study/useWorkspaceStudy";
import { Page, PageHead } from "./Page";

/**
 * Notes (S3.11): the learner's own notes for this workspace, on this device. Teachers never see them. A note saved from
 * an explanation keeps a badge for where that explanation ran.
 */
export function Notes() {
  useTitle("Notes");
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const study = useWorkspaceStudy(workspace);
  const uid = user?.uid ?? "";
  const [notes, setNotes] = useState<LocalNote[] | null>(null);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<"concept" | "newest">("concept");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [conceptKey, setConceptKey] = useState("");

  const concepts = useMemo(() => {
    if (study.status !== "ready") return [];
    return study.inputs.flatMap((input) => input.pack.concepts.map((concept) => ({ packId: input.pack.id, conceptId: concept.id, title: concept.title, packTitle: input.pack.title })));
  }, [study]);

  const titles = useMemo(() => new Map(concepts.map((concept) => [`${concept.packId}:${concept.conceptId}`, concept.title])), [concepts]);

  async function reload() {
    if (!uid) return;
    setNotes(await notesStore(uid).listWorkspace(workspace.id));
  }

  useEffect(() => {
    let live = true;
    if (!uid) return;
    notesStore(uid)
      .listWorkspace(workspace.id)
      .then((rows) => live && setNotes(rows))
      .catch(() => live && setNotes([]));
    return () => {
      live = false;
    };
  }, [uid, workspace.id]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = notes ?? [];
    if (!needle) return rows;
    return rows.filter((note) => `${note.body} ${note.anchor ?? ""}`.toLowerCase().includes(needle));
  }, [notes, query]);

  useEffect(() => {
    if (notes) announce(`${shown.length} ${shown.length === 1 ? "note" : "notes"}`);
  }, [shown.length, notes, query]);

  const first = concepts[0];
  const learnTo = first ? learnPath(`/w/${workspace.id}/packs/${first.packId}`, first.conceptId) : `/w/${workspace.id}/library`;

  async function save() {
    const body = draft.trim();
    const chosen = concepts.find((concept) => `${concept.packId}:${concept.conceptId}` === conceptKey) ?? first;
    if (!uid || !body || !chosen) return;
    await notesStore(uid).add(newNote({ workspaceId: workspace.id, packId: chosen.packId, conceptId: chosen.conceptId, body }));
    setDraft("");
    setOpen(false);
    announce("Note saved");
    await reload();
  }

  return (
    <Page>
      <PageHead
        title="Notes"
        sub="Your highlights and notes. Teachers in this workspace don't see them."
        action={
          <Button onClick={() => setOpen(true)} className="pointer-coarse:h-11">
            <Plus aria-hidden />
            New note
          </Button>
        }
      />
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 sm:max-w-xs">
          <span className="mb-1 block text-caption text-muted-foreground">Search notes</span>
          <Input value={query} placeholder="Search notes" onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === "Escape" && setQuery("")} />
        </label>
        <div role="group" aria-label="Group by" className="flex rounded-md border">
          <Button type="button" size="sm" variant={group === "concept" ? "secondary" : "ghost"} aria-pressed={group === "concept"} onClick={() => setGroup("concept")} className="pointer-coarse:h-11">
            By concept
          </Button>
          <Button type="button" size="sm" variant={group === "newest" ? "secondary" : "ghost"} aria-pressed={group === "newest"} onClick={() => setGroup("newest")} className="pointer-coarse:h-11">
            Newest
          </Button>
        </div>
      </div>

      {notes && notes.length === 0 && (
        <Empty className="rounded-lg border bg-card">
          <EmptyHeader>
            <EmptyTitle>No notes yet</EmptyTitle>
            <EmptyDescription>Highlight text while you learn, or add a note to any concept. Teachers don't see your notes.</EmptyDescription>
          </EmptyHeader>
          <Button asChild className="pointer-coarse:h-11">
            <Link to={learnTo}>Open Learn</Link>
          </Button>
        </Empty>
      )}

      {notes && notes.length > 0 && shown.length === 0 && <p role="status">No notes match “{query.trim()}”.</p>}

      {group === "newest" && shown.length > 0 && (
        <ul className="space-y-3">
          {shown.map((note) => (
            <NoteCard key={note.id} note={note} concept={titles.get(`${note.packId}:${note.conceptId ?? ""}`) ?? "Saved note"} workspaceId={workspace.id} />
          ))}
        </ul>
      )}

      {group === "concept" && shown.length > 0 &&
        [...groupByConcept(shown, titles).entries()].map(([title, rows]) => (
          <section key={title} className="space-y-3">
            <h2 className="font-display text-title-s font-semibold">{title}</h2>
            {rows.map((note) => (
              <NoteCard key={note.id} note={note} concept={title} workspaceId={workspace.id} showConcept={false} />
            ))}
          </section>
        ))}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New note</DialogTitle>
          </DialogHeader>
          {concepts.length === 0 ? (
            <p className="text-body text-muted-foreground">Open a pack first, then add a note to one of its concepts.</p>
          ) : (
            <label className="block space-y-1">
              <span className="text-caption text-muted-foreground">Concept</span>
              <select className="h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11" value={conceptKey || `${first?.packId}:${first?.conceptId}`} onChange={(event) => setConceptKey(event.target.value)}>
                {concepts.map((concept) => (
                  <option key={`${concept.packId}:${concept.conceptId}`} value={`${concept.packId}:${concept.conceptId}`}>
                    {concept.packTitle}: {concept.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Textarea value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="New note" aria-label="New note" className="min-h-32" />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} className="pointer-coarse:h-11">
              Cancel
            </Button>
            <Button onClick={() => void save()} disabled={!draft.trim() || concepts.length === 0} className="pointer-coarse:h-11">
              Save note
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function groupByConcept(notes: LocalNote[], titles: Map<string, string>): Map<string, LocalNote[]> {
  const groups = new Map<string, LocalNote[]>();
  for (const note of notes) {
    const title = titles.get(`${note.packId}:${note.conceptId ?? ""}`) ?? "Saved notes";
    const rows = groups.get(title) ?? [];
    rows.push(note);
    groups.set(title, rows);
  }
  return groups;
}

function when(ts: number): string {
  const day = (value: number) => {
    const date = new Date(value);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  };
  const diff = Math.round((day(Date.now()) - day(ts)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return new Date(ts).toLocaleDateString(undefined, { weekday: "long" });
}

function NoteCard({ note, concept, workspaceId, showConcept = true }: { note: LocalNote; concept: string; workspaceId: string; showConcept?: boolean }) {
  const to = note.conceptId ? learnPath(`/w/${workspaceId}/packs/${note.packId}`, note.conceptId) : `/w/${workspaceId}/packs/${note.packId}`;
  return (
    <article className="space-y-2 rounded-lg border bg-card p-4">
      {showConcept && <p className="text-caption text-muted-foreground">{concept}</p>}
      {note.kind === "highlight" && note.anchor && <p className="rounded-md bg-mark px-2 py-1 font-reading text-foreground">{note.anchor}</p>}
      {note.kind !== "highlight" && note.anchor && <p className="rounded-md bg-muted px-2 py-1 font-reading">{note.anchor}</p>}
      {note.body.trim() && (
        <div className="text-body">
          <Markdown>{note.body}</Markdown>
        </div>
      )}
      {note.ranOn && <RunBadge target={note.ranOn} />}
      <p className="flex flex-wrap items-center gap-3 text-caption text-muted-foreground">
        <Link to={to} className="underline-offset-4 hover:underline pointer-coarse:py-3">
          Open the concept
        </Link>
        <span>{when(note.createdAt)}</span>
      </p>
    </article>
  );
}
