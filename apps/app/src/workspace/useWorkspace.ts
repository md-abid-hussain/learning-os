import { useEffect, useMemo } from "react";
import { hasAtLeast, personalWorkspaceId, type Role } from "@learning-os/schema";
import { useAuth } from "@/auth/AuthProvider";
import { activeWorkspaceId, setActiveWorkspace } from "@/data/device";
import { useMemberships } from "./MembershipProvider";
import type { WorkspaceSummary } from "./types";

/** The workspace this page load opened: read once, because changing it reloads the page (each workspace has its own device database). */
const OPENED = activeWorkspaceId();

export interface WorkspaceApi {
  /** Where the person is working. Personal until they open a group or organisation they belong to. */
  workspace: WorkspaceSummary;
  /** Every workspace they can open, Personal first. */
  all: WorkspaceSummary[];
  /** True while the workspace the page opened on is still being looked up (Personal is always available). */
  loading: boolean;
  /** Does the person's role here reach `min` (learner < teacher < admin < owner)? */
  can(min: Role): boolean;
  /** Open another workspace: its data lives in its own device database, so the page reloads. */
  switchTo(id: string): void;
}

/** What `switchTo` does to the page; replaced in tests. */
export const pageControl = { reload: () => location.reload() };

export function useWorkspace(): WorkspaceApi {
  const { user, isGuest } = useAuth();
  const { groups, status } = useMemberships();
  const uid = user?.uid ?? "";
  const opened = isGuest ? null : OPENED;

  // The page opened on a workspace the person no longer belongs to: go back to Personal rather than show its data.
  const gone = Boolean(opened) && Boolean(uid) && status === "ready" && !groups.some((g) => g.id === opened);
  useEffect(() => {
    if (!gone) return;
    setActiveWorkspace(uid, null);
    pageControl.reload();
  }, [gone, uid]);

  return useMemo(() => {
    const personal: WorkspaceSummary = { id: personalWorkspaceId(uid), name: "Personal", type: "personal", role: "owner" };
    const all = [personal, ...groups.map(({ id, name, type, role }): WorkspaceSummary => ({ id, name, type, role }))];
    const open = opened ? all.find((w) => w.id === opened) : undefined;
    // Not known yet (still reading, or offline with nothing remembered): the least privilege, and never the Personal label on group data.
    const unknown: WorkspaceSummary = { id: opened ?? personal.id, name: "Workspace", type: "group", role: "learner" };
    const workspace = open ?? (opened ? unknown : personal);
    return {
      workspace,
      all,
      loading: Boolean(opened) && !open,
      can: (min) => hasAtLeast(workspace.role, min),
      switchTo(id) {
        if (!uid || id === workspace.id) return;
        const target = all.find((w) => w.id === id);
        if (!target) return;
        setActiveWorkspace(uid, target.type === "personal" ? null : target.id);
        pageControl.reload();
      },
    };
  }, [uid, opened, groups]);
}
