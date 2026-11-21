import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { Markdown } from "@/components/Markdown";
import { Button } from "@/components/ui/button";
import { notesStore, type LocalNote } from "@/notes/notes";

/**
 * The notes a learner saved on one pack (from an answer to a question on a passage, or from research). Private and on
 * this device. The full Notes screen (S3.11) is not built yet, so this is where a saved note can be read and removed.
 * Shows nothing until there is a note.
 */
export function PackNotes({ workspaceId, packId, version = 0 }: { workspaceId: string; packId: string; /** Changes when a note is added elsewhere on the page, so the list reloads. */ version?: number }) {
  const { user } = useAuth();
  const uid = user?.uid;
  const [notes, setNotes] = useState<LocalNote[]>([]);

  const load = useCallback(async () => {
    if (!uid) return;
    try {
      setNotes(await notesStore(uid).list(workspaceId, packId));
    } catch {
      setNotes([]);
    }
  }, [uid, workspaceId, packId]);
  useEffect(() => {
    void load();
  }, [load, version]);

  if (!uid || notes.length === 0) return null;
  return (
    <section aria-labelledby="pack-notes-title" className="space-y-3">
      <h2 id="pack-notes-title" className="font-display text-title-s font-semibold">
        Your notes on this pack
      </h2>
      <p className="text-caption text-muted-foreground">Only you can see these. They are saved on this device.</p>
      <ul className="space-y-3">
        {notes.map((note) => (
          <li key={note.id} className="space-y-2 rounded-lg border bg-card p-4 text-body">
            <Markdown>{note.body}</Markdown>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void notesStore(uid).remove(note.id).then(load)}
              className="pointer-coarse:h-11"
              aria-label={`Delete this note: ${note.body.slice(0, 40).replace(/\s+/g, " ")}`}
            >
              Delete
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
