/** Routes of the study screens (screen specs S3.1 to S3.7), in one place so a link and its route cannot drift apart. */
export const packBase = (workspaceId: string, packId: string) => `/w/${workspaceId}/packs/${packId}`;
export const learnPath = (base: string, conceptId: string) => `${base}/learn/${conceptId}`;
export const teachBackPath = (base: string, conceptId: string) => `${learnPath(base, conceptId)}/teach-back`;
/** `setId` is a concept id for "this concept's questions", or nothing for the whole pack. */
export const practicePath = (base: string, setId?: string) => (setId ? `${base}/practice/${setId}` : `${base}/practice`);
export const cardsPath = (base: string, conceptId?: string) => (conceptId ? `${base}/cards?concept=${encodeURIComponent(conceptId)}` : `${base}/cards`);

/** Where a concept's next action goes: Learn opens the explanation, Practise its questions, Review its cards (S3.3, S3.9). */
export function conceptActionPath(base: string, action: "learn" | "practise" | "review", conceptId: string): string {
  return action === "learn" ? learnPath(base, conceptId) : action === "practise" ? practicePath(base, conceptId) : cardsPath(base, conceptId);
}
