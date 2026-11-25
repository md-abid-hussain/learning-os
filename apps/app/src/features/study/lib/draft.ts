/**
 * A written answer that could not be marked (offline with no device model, device-only with no model, the allowance used up)
 * is kept, so leaving the question or reloading does not lose it. Stored on this device only, per pack and question.
 */
export const draftKey = (packId: string, questionId: string) => `learningOs.draft.v1.${packId}.${questionId}`;

export function readDraft(packId: string, questionId: string): string {
  try {
    return localStorage.getItem(draftKey(packId, questionId)) ?? "";
  } catch {
    return "";
  }
}

export function writeDraft(packId: string, questionId: string, text: string): void {
  try {
    if (text.trim() === "") localStorage.removeItem(draftKey(packId, questionId));
    else localStorage.setItem(draftKey(packId, questionId), text.slice(0, 40_000));
  } catch {
    // Storage blocked or full: the answer stays in the box for this visit.
  }
}
