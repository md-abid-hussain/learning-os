import { useMemo } from "react";
import { useParams } from "react-router";
import { personalWorkspaceId } from "@learning-os/schema";
import { useAuth } from "@/auth/AuthProvider";
import type { WorkspaceOpenError } from "./bootstrap";
import { storage } from "@/lib/storage";
import type { WorkspaceSummary } from "./bootstrap";
import { useMemberships } from "./MembershipProvider";

/**
 * Development only: `localStorage["learning-os:dev-role"] = "teacher" | "admin" | "learner"` makes the shell behave as if the
 * person had that role in an organisation workspace, so each role's Dock can be checked before group and organisation
 * workspaces exist. Removed from production builds.
 */
function devRole(workspace: WorkspaceSummary): WorkspaceSummary {
  if (!import.meta.env.DEV) return workspace;
  const role = storage.get("learning-os:dev-role");
  if (role !== "teacher" && role !== "admin" && role !== "owner" && role !== "learner") return workspace;
  return { id: workspace.id, name: "Bright Path Coaching", type: "org", role };
}

/**
 * The person's current workspace: the one in the URL (`/w/:wid`) when they belong to it, otherwise their Personal one (an unknown
 * workspace id is left to the shell, which says "No access"). While a group is still being looked for this is `loading`.
 *
 * While the Personal workspace is being created or read this is `loading`. When it cannot be
 * read (rules not deployed to this project yet, for example) the app still opens, on an unsynced Personal
 * workspace with the same id, and `error` says why.
 */
export function useCurrentWorkspace(): { workspace: WorkspaceSummary | null; loading: boolean; error: WorkspaceOpenError["reason"] | null } {
  const { user, workspace, workspaceError, status } = useAuth();
  const { wid } = useParams();
  const { groups, status: groupStatus } = useMemberships();
  return useMemo(() => {
    if (status !== "signed-in" || !user) return { workspace: null, loading: status === "loading", error: null };
    if (wid && wid !== personalWorkspaceId(user.uid) && !wid.startsWith("p_")) {
      const group = groups.find((g) => g.id === wid);
      if (group) return { workspace: { id: group.id, name: group.name, type: group.type, role: group.role }, loading: false, error: null };
      if (groupStatus === "loading") return { workspace: null, loading: true, error: null };
    }
    if (workspace) return { workspace: devRole(workspace), loading: false, error: workspaceError };
    if (workspaceError) {
      const fallback: WorkspaceSummary = { id: personalWorkspaceId(user.uid), name: "Personal", type: "personal", role: "owner" };
      return { workspace: fallback, loading: false, error: workspaceError };
    }
    return { workspace: null, loading: true, error: null };
  }, [user, workspace, workspaceError, status, wid, groups, groupStatus]);
}
