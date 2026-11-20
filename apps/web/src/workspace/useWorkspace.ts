import { useMemo } from "react";
import { personalWorkspaceId } from "@learning-os/schema";
import { useAuth } from "@/auth/AuthProvider";
import type { WorkspaceOpenError } from "./bootstrap";
import { storage } from "@/lib/storage";
import type { WorkspaceSummary } from "./bootstrap";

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
 * The person's current workspace. While it is being created or read this is `loading`. When it cannot be
 * read (rules not deployed to this project yet, for example) the app still opens, on an unsynced Personal
 * workspace with the same id, and `error` says why.
 */
export function useCurrentWorkspace(): { workspace: WorkspaceSummary | null; loading: boolean; error: WorkspaceOpenError["reason"] | null } {
  const { user, workspace, workspaceError, status } = useAuth();
  return useMemo(() => {
    if (status !== "signed-in" || !user) return { workspace: null, loading: status === "loading", error: null };
    if (workspace) return { workspace: devRole(workspace), loading: false, error: null };
    if (workspaceError) {
      const fallback: WorkspaceSummary = { id: personalWorkspaceId(user.uid), name: "Personal", type: "personal", role: "owner" };
      return { workspace: fallback, loading: false, error: workspaceError };
    }
    return { workspace: null, loading: true, error: null };
  }, [user, workspace, workspaceError, status]);
}
