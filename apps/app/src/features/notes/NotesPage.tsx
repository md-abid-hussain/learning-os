import { BookOpen, ChevronRight, Cloud, FileUp, Laptop, Lock, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import type { NoteRow } from "@/data/db";
import { editNote, groupNotes, NOTE_TEXT_MAX, NoteTooLongError, type NoteCourseGroup } from "@/data/notes";
import { learnPath, packBase } from "@/features/study/lib/paths";
import { useAllPacks } from "@/features/study/lib/usePacks";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { VisualBlocks } from "@/visuals/VisualBlocks";
import { toast } from "sonner";
import { deleteWithUndo, saveWithUndo, useAllNotes, useCourseTitles } from "./lib/useNotes";
import { IMPORT_ACCEPT, importFile } from "./lib/importFile";
import { AskBox, Conversation, RecentThreads, useAgent } from "@/agent";
import { displayLocale } from "@/lib/locale";
import { usePullSavedPassages } from "@/features/capture/useSavedPassages";

const dateFmt = new Intl.DateTimeFormat(displayLocale(), { day: "numeric", month: "short" });

/** Where "Open" takes a note: its concept in Learn, scrolled to the highlight; or the unit when there is no concept. */
function sourcePath(note: NoteRow): string | null {
  if (!note.packId) return null;
  const base = packBase(note.packId);
  if (!note.conceptId) return base;
  return note.quote ? `${learnPath(base, note.conceptId)}?hl=${note.id}` : learnPath(base, note.conceptId);
}

/**
 * Notes: every highlight and note this person saved, by course and unit (collapsed until opened), rendered as Markdown
 * with maths. Read from this device; private to the person (screen spec S3.11).
 */
export function Component() {
  useTitle("Notes");
  usePullSavedPassages();
  const notes = useAllNotes();
  const titles = useCourseTitles();
  const [query, setQuery] = useState("");
  /** The open composer and what it starts with (empty for a typed note, the file's text for an import). */
  const [composing, setComposing] = useState<{ text: string; key: number } | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const newNote = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function takeFile(file: File | undefined) {
    if (!file || importing) return;
    setImporting(`Reading ${file.name}…`);
    try {
      const draft = await importFile(file, (label) => setImporting(label));
      setComposing({ text: draft.text, key: Date.now() });
      if (draft.trimmed) toast("That file is longer than one note. The draft keeps the start.");
    } catch (error) {
      toast(error instanceof Error && error.message ? error.message : "That file could not be read.");
    } finally {
      setImporting(null);
    }
  }
  const groups = useMemo(() => (notes ? groupNotes(notes, titles, query) : []), [notes, titles, query]);
  const shown = groups.reduce((n, g) => n + g.count, 0);
  const searching = query.trim() !== "";

  return (
    <div
      className={cn("flex max-w-[820px] flex-col gap-6 rounded-[12px]", dragging && "outline-2 outline-dashed outline-cloud outline-offset-8")}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        void takeFile(e.dataTransfer.files[0]);
      }}
    >
      <header className="flex flex-wrap items-center gap-x-2 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
          <h1 className="text-h1">Notes</h1>
          <p className="inline-flex items-center gap-1.5 text-small text-ink-2">
            <Lock aria-hidden="true" className="size-3.5" />
            Only you can see these, not teachers or admins.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <input ref={picker} type="file" accept={IMPORT_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose a file to import" onChange={(e) => (void takeFile(e.target.files?.[0]), (e.target.value = ""))} />
          <Button variant="outline" disabled={importing !== null} onClick={() => picker.current?.click()}>
            <FileUp aria-hidden="true" /> Import
          </Button>
          <Button ref={newNote} onClick={() => setComposing({ text: "", key: Date.now() })} aria-expanded={composing !== null}>
            <Plus aria-hidden="true" /> New note
          </Button>
        </div>
      </header>

      <AskForNote />

      {importing && (
        <p role="status" className="text-small text-ink-2">
          {importing}
        </p>
      )}

      {composing && (
        <Composer
          key={composing.key}
          initial={composing.text}
          onDone={() => {
            setComposing(null);
            // The form is gone: focus goes back to the button that opened it, not to the top of the page.
            requestAnimationFrame(() => newNote.current?.focus());
          }}
        />
      )}

      {notes === undefined ? null : notes.length === 0 ? (
        // The empty state is for an empty page: never under an open editor (S9).
        !composing && !importing && <Empty onImport={() => picker.current?.click()} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <SearchField value={query} onChange={setQuery} />
            <span className="ml-auto text-caption text-ink-2">Drop a file here to import it</span>
          </div>
          <p aria-live="polite" className="sr-only">
            {searching ? `${shown} ${shown === 1 ? "note matches" : "notes match"}` : ""}
          </p>
          {groups.length === 0 ? (
            <p className="text-small text-ink-2">No notes match “{query.trim()}”.</p>
          ) : (
            <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-surface">
              {groups.map((g) => (
                <CourseSection key={g.key} group={g} forceOpen={searching} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * "Ask for a note" (C12): the study agent researches the learner's library and the web, then drafts the note with its sources
 * as a card to edit and save. Saving writes it to the personal database only (claim `notes-private`); nothing is saved without
 * the learner's click.
 */
function AskForNote() {
  const agent = useAgent("notes", { web: "auto" });
  return (
    <section aria-label="Ask for a note" className="flex flex-col gap-3">
      <AskBox agent={agent} label="Ask for a note" placeholder="Ask for a note: “CPU scheduling, with an example”">
        <span className="min-w-0 truncate px-1 text-caption text-ink-2">Uses your library and the web. Nothing is saved until you save it.</span>
      </AskBox>
      <RecentThreads agent={agent} />
      <Conversation agent={agent} />
    </section>
  );
}

function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="relative flex min-w-[200px] flex-[0_1_320px] items-center">
      <span className="sr-only">Search notes</span>
      <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 size-4 text-ink-2" />
      <input
        type="search"
        value={value}
        placeholder="Search notes"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onChange("");
        }}
        className="h-8 w-full rounded-[8px] border border-line bg-surface pl-8 pr-2.5 text-small placeholder:text-ink-2"
      />
    </label>
  );
}

function Empty({ onImport }: { onImport: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-[12px] border border-dashed border-line p-6">
      <h2 className="text-body font-medium">No notes yet</h2>
      <p className="text-small text-ink-2">Highlight words while you learn, write a note, or import a file (PDF, Word, text, Markdown or a photo). You can also drop a file here. Only you can see your notes.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={onImport}>
          <FileUp aria-hidden="true" className="size-4" /> Import a file
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link to="/study">Open Study</Link>
        </Button>
      </div>
    </div>
  );
}

function CourseSection({ group, forceOpen }: { group: NoteCourseGroup; forceOpen: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const expanded = open || forceOpen;
  return (
    <section>
      <h2>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-[52px] w-full items-center gap-2 px-4 py-3 text-left hover:bg-surface-2"
        >
          <ChevronRight aria-hidden="true" className={cn("size-4 shrink-0 text-ink-2 transition-transform", expanded && "rotate-90")} />
          <span className="min-w-0 flex-1 truncate text-body font-medium">{group.title}</span>
          <span className="text-small text-ink-2">{group.count}</span>
        </button>
      </h2>
      {expanded && (
        <div id={id} className="border-t border-line">
          {group.units.map((u) => (
            <div key={u.key}>
              {(group.units.length > 1 || u.title !== group.title) && <h3 className="bg-surface-2 px-4 py-1.5 text-small font-medium text-ink-2">{u.title}</h3>}
              <ul className="divide-y divide-line">
                {u.notes.map((n) => (
                  <li key={n.id} className="px-4 pb-3 pt-4">
                    <NoteCard note={n} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function NoteCard({ note }: { note: NoteRow }) {
  const [editing, setEditing] = useState(false);
  const to = sourcePath(note);
  return (
    <article className="flex flex-col gap-2.5">
      {note.quote && (
        <blockquote className="rounded-[8px] bg-surface-2 px-3 py-2 text-ink">
          <span className="sr-only">Highlight: </span>
          <Markdown inline>{note.quote}</Markdown>
        </blockquote>
      )}
      {editing ? (
        <Editor note={note} onDone={() => setEditing(false)} />
      ) : (
        note.text && (
          <Markdown>{note.text}</Markdown>
        )
      )}
      {note.visual != null && <VisualBlocks input={note.visual} />}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-caption text-ink-2">
        {note.conceptTitle && <span className="font-medium text-ink">{note.conceptTitle}</span>}
        <span>{dateFmt.format(note.createdAt)}</span>
        {note.ranOn && (
          <Chip tone={note.ranOn}>
            {note.ranOn === "device" ? <Laptop aria-hidden="true" className="size-3.5" /> : <Cloud aria-hidden="true" className="size-3.5" />}
            {note.ranOn === "device" ? "On device" : "Cloud"}
          </Chip>
        )}
        <span className="ml-auto flex items-center gap-0.5">
          {to && (
            <Button asChild variant="ghost" size="sm" className="px-2">
              <Link to={to} aria-label={`Open in lesson: ${note.conceptTitle ?? "the source"}`}>
                <BookOpen aria-hidden="true" className="!size-3.5" /> Open in lesson
              </Link>
            </Button>
          )}
          {!editing && (
            <Button variant="ghost" size="icon" className="size-7" aria-label="Edit note" onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" className="size-3.5" />
            </Button>
          )}
          <Button variant="ghost" size="icon" className="size-7" aria-label="Delete note" onClick={() => void deleteWithUndo(note.id)}>
            <Trash2 aria-hidden="true" className="size-3.5" />
          </Button>
        </span>
      </div>
    </article>
  );
}

function NoteText({ value, onChange, onSave, onCancel, label }: { value: string; onChange: (v: string) => void; onSave: () => void; onCancel: () => void; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <textarea
      ref={ref}
      aria-label={label}
      value={value}
      maxLength={NOTE_TEXT_MAX}
      rows={value.length > 400 ? 12 : 4}
      placeholder="Write in Markdown. Maths in $…$"
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSave();
      }}
      className="w-full resize-y rounded-[8px] border border-line bg-surface p-3 text-small leading-6"
    />
  );
}

function Editor({ note, onDone }: { note: NoteRow; onDone: () => void }) {
  const [text, setText] = useState(note.text);
  const save = async () => {
    try {
      await editNote(note.id, text);
      onDone();
    } catch (error) {
      toast(error instanceof NoteTooLongError ? error.message : "That could not be saved on this device.");
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <NoteText label="Edit note" value={text} onChange={setText} onSave={() => void save()} onCancel={onDone} />
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void save()}>
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** A typed note, optionally filed under a unit on this device. */
function Composer({ onDone, initial = "" }: { onDone: () => void; initial?: string }) {
  const packs = useAllPacks();
  const titles = useCourseTitles();
  const [text, setText] = useState(initial);
  const [packId, setPackId] = useState("");
  const save = async () => {
    if (!text.trim()) return onDone();
    const found = packs?.find((p) => p.row.id === packId);
    const links = found
      ? { packId: found.row.id, courseId: found.row.courseId, courseTitle: titles.get(found.row.courseId), unitIndex: found.row.unitIndex, unitTitle: found.pack.title }
      : {};
    if (await saveWithUndo({ ...links, source: "typed", text }, "Note saved")) onDone();
  };
  return (
    <div className="flex flex-col gap-2.5 rounded-[12px] border border-line bg-surface p-4">
      <NoteText label="New note" value={text} onChange={setText} onSave={() => void save()} onCancel={onDone} />
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-small text-ink-2">
          Unit
          <select value={packId} onChange={(e) => setPackId(e.target.value)} className="h-8 max-w-[240px] rounded-[8px] border border-line bg-surface px-2 text-small text-ink">
            <option value="">None</option>
            {(packs ?? []).map((p) => (
              <option key={p.row.id} value={p.row.id}>
                {p.pack.title}
              </option>
            ))}
          </select>
        </label>
        <span className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void save()}>
            Save note
          </Button>
        </span>
      </div>
    </div>
  );
}
