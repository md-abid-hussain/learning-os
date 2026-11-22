import { personalWorkspaceId, type Role } from "@learning-os/schema";
import { storage } from "@/lib/storage";
import type { WorkspaceSummary } from "./bootstrap";
import type { Membership } from "./groups";

/**
 * The last workspace and group list for one person, so a reload can open before Firestore answers.
 * Keys include the uid: a second person on this browser never sees the first person's workspace.
 */

const ROLES = new Set<Role>(["owner", "admin", "teacher", "learner"]);
const TYPES = new Set(["personal", "group", "org"]);

const workspaceKey = (uid: string) => `learning-os:workspace:${uid}`;
const groupsKey = (uid: string) => `learning-os:groups:${uid}`;

function readJson(key: string): unknown {
  const raw = storage.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function isSummary(value: unknown): value is WorkspaceSummary {
  if (!value || typeof value !== "object") return false;
  const row = value as WorkspaceSummary;
  return (
    typeof row.id === "string" &&
    row.id.length > 0 &&
    row.id.length < 200 &&
    typeof row.name === "string" &&
    row.name.length > 0 &&
    row.name.length <= 80 &&
    TYPES.has(row.type) &&
    ROLES.has(row.role)
  );
}

/** The Personal workspace this browser last opened for this person, or nothing if the cache is missing or for someone else. */
export function readRememberedPersonal(uid: string): WorkspaceSummary | null {
  const row = readJson(workspaceKey(uid));
  if (!isSummary(row) || row.type !== "personal" || row.id !== personalWorkspaceId(uid)) return null;
  return { id: row.id, name: row.name, type: row.type, role: row.role };
}

export function rememberPersonal(uid: string, workspace: WorkspaceSummary) {
  if (workspace.type !== "personal" || workspace.id !== personalWorkspaceId(uid)) return;
  storage.set(workspaceKey(uid), JSON.stringify({ id: workspace.id, name: workspace.name, type: workspace.type, role: workspace.role }));
}

/** A denied open must not come back from this browser on the next attempt. */
export function forgetPersonal(uid: string) {
  storage.remove(workspaceKey(uid));
}

/** Group memberships last read for this person. `null` means this browser has never stored a list for them. */
export function readRememberedGroups(uid: string): Membership[] | null {
  const value = readJson(groupsKey(uid));
  if (!Array.isArray(value)) return null;
  const groups: Membership[] = [];
  for (const item of value) {
    if (!isSummary(item) || item.type === "personal") return null;
    const batchIds = (item as Membership).batchIds;
    if (!Array.isArray(batchIds) || batchIds.some((id) => typeof id !== "string")) return null;
    groups.push({ id: item.id, name: item.name, type: item.type, role: item.role, batchIds });
  }
  return groups;
}

export function forgetGroups(uid: string) {
  storage.remove(groupsKey(uid));
}

export function rememberGroups(uid: string, groups: Membership[]) {
  storage.set(
    groupsKey(uid),
    JSON.stringify(groups.map((group) => ({ id: group.id, name: group.name, type: group.type, role: group.role, batchIds: group.batchIds }))),
  );
}
