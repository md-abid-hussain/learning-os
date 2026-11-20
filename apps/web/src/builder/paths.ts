import type { ItemRef } from "./checks";

/** Routes of the Pack Builder (screen specs S2.1 to S2.6), in one place so a link and its route cannot drift apart. */
export const newPackPath = (workspaceId: string, draftId?: string) => `/w/${workspaceId}/builder/new${draftId ? `?draft=${encodeURIComponent(draftId)}` : ""}`;
export const buildPath = (workspaceId: string, packId: string) => `/w/${workspaceId}/builder/${packId}/build`;
export const reviewPath = (workspaceId: string, packId: string) => `/w/${workspaceId}/builder/${packId}/review`;
export const itemPath = (workspaceId: string, packId: string, item: ItemRef) => `${reviewPath(workspaceId, packId)}/${item.type}/${item.id}`;
export const versionsPath = (workspaceId: string, packId: string) => `${reviewPath(workspaceId, packId)}/versions`;
export const publishPath = (workspaceId: string, packId: string) => `${reviewPath(workspaceId, packId)}?publish=1`;
