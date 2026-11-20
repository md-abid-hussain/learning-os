import { packBase } from "@/study/paths";

/** Routes of the Pack Builder (screen specs S2.1 to S2.6), in one place so a link and its route cannot drift apart. */
export const newPackPath = (workspaceId: string, draftId?: string) => `/w/${workspaceId}/builder/new${draftId ? `?draft=${encodeURIComponent(draftId)}` : ""}`;
export const buildPath = (workspaceId: string, packId: string) => `/w/${workspaceId}/builder/${packId}/build`;
/** Where a built draft is reviewed. Until the review screens exist this opens the draft as a learner would see it. */
export const reviewPath = (workspaceId: string, packId: string) => packBase(workspaceId, packId);
