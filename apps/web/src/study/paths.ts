/** Routes of the study screens (screen specs S3.1 to S3.7), in one place so a link and its route cannot drift apart. */
export const packBase = (workspaceId: string, packId: string) => `/w/${workspaceId}/packs/${packId}`;
export const learnPath = (base: string, conceptId: string) => `${base}/learn/${conceptId}`;
/** `setId` is a concept id for "this concept's questions", or nothing for the whole pack. */
export const practicePath = (base: string, setId?: string) => (setId ? `${base}/practice/${setId}` : `${base}/practice`);
export const cardsPath = (base: string, conceptId?: string) => (conceptId ? `${base}/cards?concept=${encodeURIComponent(conceptId)}` : `${base}/cards`);
