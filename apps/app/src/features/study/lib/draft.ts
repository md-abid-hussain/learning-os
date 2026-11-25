/**
 * A written answer that could not be marked (offline with no device model, device-only with no model, the allowance used up)
 * is kept, so leaving the question or reloading does not lose it. Stored on this device only, per pack and question.
 */
/** Scoped by the signed-in person, so two accounts on one browser never see each other's drafts. */
export const draftKey = (uid: string, packId: string, questionId: string) => `learningOs.draft.v2.${uid}.${packId}.${questionId}`;

export function readDraft(uid: string, packId: string, questionId: string): string {
  try {
    return localStorage.getItem(draftKey(uid, packId, questionId)) ?? "";
  } catch {
    return "";
  }
}

export function writeDraft(uid: string, packId: string, questionId: string, text: string): void {
  try {
    if (text.trim() === "") localStorage.removeItem(draftKey(uid, packId, questionId));
    else localStorage.setItem(draftKey(uid, packId, questionId), text.slice(0, 40_000));
  } catch {
    // Storage blocked or full: the answer stays in the box for this visit.
  }
}
