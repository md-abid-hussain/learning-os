import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { toast } from "sonner";
import { db, personalDb, type NoteRow } from "@/data/db";
import { NoteTooLongError, removeNote, restoreNote, saveNote, type NewNote } from "@/data/notes";

/** Where a note made on a unit's screen belongs: its course and unit, with titles copied in. `undefined` while loading. */
export function useUnitLinks(packId: string, unitTitle: string): Pick<NewNote, "courseId" | "courseTitle" | "packId" | "unitIndex" | "unitTitle"> | undefined {
  const row = useLiveQuery(async () => {
    const pack = await db.packs.get(packId);
    const course = pack ? await db.courses.get(pack.courseId) : undefined;
    return { pack: pack ?? null, course: course ?? null };
  }, [packId]);
  return useMemo(() => {
    if (!row) return undefined;
    return {
      packId,
      unitTitle,
      ...(row.pack ? { courseId: row.pack.courseId, unitIndex: row.pack.unitIndex } : {}),
      ...(row.course ? { courseTitle: row.course.title } : {}),
    };
  }, [row, packId, unitTitle]);
}

/** This concept's notes on this device, live. `undefined` while the first read is pending. */
export function useConceptNotes(packId: string, conceptId: string): NoteRow[] | undefined {
  return useLiveQuery(() => personalDb.notes.where("conceptId").equals(conceptId).filter((n) => n.packId === packId).toArray(), [packId, conceptId]);
}

/** Every note on this device, live. `undefined` while the first read is pending. */
export function useAllNotes(): NoteRow[] | undefined {
  return useLiveQuery(() => personalDb.notes.toArray(), []);
}

/** Course titles on this device, for grouping notes under a course's current name. */
export function useCourseTitles(): Map<string, string> {
  const rows = useLiveQuery(() => db.courses.toArray(), []);
  return useMemo(() => new Map((rows ?? []).map((c) => [c.id, c.title])), [rows]);
}

/** Save a note and say so, with Undo. Resolves with the saved note, or null when it could not be saved (the toast says why). */
export async function saveWithUndo(input: NewNote, message: string, onUndo?: () => void): Promise<NoteRow | null> {
  try {
    const note = await saveNote(input);
    toast(message, {
      action: {
        label: "Undo",
        onClick: () => {
          void removeNote(note.id);
          onUndo?.();
        },
      },
    });
    return note;
  } catch (error) {
    toast(error instanceof NoteTooLongError ? error.message : "That could not be saved on this device.");
    return null;
  }
}

/** Delete a note and offer Undo, which puts it back as it was. */
export async function deleteWithUndo(id: string): Promise<void> {
  const removed = await removeNote(id);
  if (!removed) return;
  toast("Note deleted", { action: { label: "Undo", onClick: () => void restoreNote(removed) } });
}
