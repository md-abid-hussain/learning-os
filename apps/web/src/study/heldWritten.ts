/** A written setup answer that could not be graded. It is not a study event. */
export interface HeldWritten {
  questionId: string;
  packId: string;
  conceptId: string;
  text: string;
  jobId?: string;
}

type Bag = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export function heldWrittenKey(uid: string, workspaceId: string): string {
  return `learning-os:held-written:${uid}:${workspaceId}`;
}

/** What to keep for this visit. A skip, a graded answer, and an empty box keep nothing. */
export function heldFromResult(result: string, text: string, jobId?: string): { text: string; jobId?: string } | null {
  if (result !== "ungraded") return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  return jobId ? { text: trimmed, jobId } : { text: trimmed };
}

function parse(raw: string | null): HeldWritten[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as unknown;
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is HeldWritten => {
      if (!item || typeof item !== "object") return false;
      const row = item as Partial<HeldWritten>;
      return typeof row.questionId === "string" && typeof row.packId === "string" && typeof row.conceptId === "string" && typeof row.text === "string" && row.text.length > 0;
    });
  } catch {
    return [];
  }
}

export function readHeldWritten(store: Bag, uid: string, workspaceId: string): HeldWritten[] {
  try {
    return parse(store.getItem(heldWrittenKey(uid, workspaceId)));
  } catch {
    return [];
  }
}

export function rememberHeldWritten(store: Bag, uid: string, workspaceId: string, item: HeldWritten) {
  const next = readHeldWritten(store, uid, workspaceId).filter((row) => row.questionId !== item.questionId);
  next.push(item);
  try {
    store.setItem(heldWrittenKey(uid, workspaceId), JSON.stringify(next));
  } catch {
    // The visit still counts the answer as ungraded. The text just will not survive a reload.
  }
}

export function clearHeldWritten(store: Bag, uid: string, workspaceId: string) {
  try {
    store.removeItem(heldWrittenKey(uid, workspaceId));
  } catch {
    // Nothing stored, or the tab blocked storage.
  }
}
