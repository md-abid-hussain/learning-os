import { useMemo, type ReactNode } from "react";
import { Navigate, Outlet, useLocation, useParams } from "react-router";
import { personalWorkspaceId } from "@learning-os/schema";
import { Banner } from "@/components/Banner";
import { useAuth } from "@/auth/AuthProvider";
import { Skeleton } from "@/components/ui/skeleton";
import { NoAccess, NotFound } from "@/pages/States";
import { Shell } from "@/shell/Shell";
import { WorkspaceContext, useWorkspace as useWorkspaceState, type WorkspaceState } from "@/shell/WorkspaceContext";
import { buildDock, canOpenApp, dockKind, homePath, rememberJoinLink, type AppId } from "@/shell/nav";
import { useCurrentWorkspace } from "@/workspace/useWorkspace";
import { MembershipProvider, useMemberships } from "@/workspace/MembershipProvider";
import type { WorkspaceSummary } from "@/workspace/bootstrap";

/** Signed-out people go to /sign-in, and come back to the page they asked for after signing in. */
export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading") return <Opening />;
  if (status === "signed-out") {
    rememberJoinLink(location.pathname);
    return <Navigate to="/sign-in" replace state={{ from: location.pathname + location.search }} />;
  }
  return (
    <MembershipProvider>
      <Outlet />
    </MembershipProvider>
  );
}

export function Opening() {
  return (
    <main className="grid min-h-dvh place-items-center bg-background p-6">
      <div className="w-full max-w-sm space-y-3" role="status">
        <p className="text-body text-muted-foreground">Opening your workspace…</p>
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
      </div>
    </main>
  );
}

/** `/` and `/w/:wid` open the person's workspace at their role's first Dock item. */
export function RootRedirect() {
  const { workspace, loading } = useCurrentWorkspace();
  if (loading || !workspace) return <Opening />;
  return <Navigate to={homePath(workspace)} replace />;
}

/**
 * The signed-in shell. The workspace comes from the URL (`/w/:wid`) or, for `/settings/...`, from the person's
 * own workspace. A workspace the person isn't in gets the "No access" state, still inside their own shell.
 */
export function ShellRoute({ children, focus = false, showDock = true }: { children: ReactNode; focus?: boolean; showDock?: boolean }) {
  const { wid } = useParams();
  const { user } = useAuth();
  const { workspace, loading, error } = useCurrentWorkspace();
  const { groups } = useMemberships();

  const value = useMemo<WorkspaceState | null>(() => {
    if (!workspace || !user) return null;
    const kind = dockKind(workspace.role, workspace.type);
    return {
      workspace,
      workspaces: [...(workspace.type === "personal" ? [workspace] : [{ id: personalWorkspaceId(user.uid), name: "Personal", type: "personal" as const, role: "owner" as const }]), ...groups.filter((m) => m.id !== workspace.id).map(({ id, name, type, role }): WorkspaceSummary => ({ id, name, type, role })), ...(workspace.type === "personal" ? [] : [workspace])],
      kind,
      dock: buildDock(kind),
      admin: kind === "admin",
      personalId: workspace.type === "personal" ? workspace.id : personalWorkspaceId(user.uid),
    };
  }, [workspace, user, groups]);

  if (loading || !value) return <Opening />;
  const foreign = wid !== undefined && wid !== value.workspace.id;

  if (focus) {
    // A focus layout (a running test) has no shell: its own page supplies the bar, and nothing else is in the DOM.
    return <WorkspaceContext value={value}>{foreign ? <NoAccess home={homePath(value.workspace)} /> : children}</WorkspaceContext>;
  }

  return (
    <WorkspaceContext value={value}>
      <Shell showDock={showDock}>
        {error && <Banner tone="warning" title="Your workspace couldn't be opened" text={error === "denied" ? "Your account can't reach its data yet, so nothing will sync." : "Nothing will sync until the connection is back. Studying still works."} />}
        {foreign ? <NoAccess home={homePath(value.workspace)} /> : children}
      </Shell>
    </WorkspaceContext>
  );
}

/** Only roles that have this app in their Dock may open it; anyone else sees "No access". */
export function RequireApp({ app, children }: { app: AppId; children: ReactNode }) {
  const { kind, workspace } = useWorkspaceState();
  return canOpenApp(app, kind, workspace.type) ? children : <NoAccess home={homePath(workspace)} />;
}

/** Anything under /w/:wid that no route matches. */
export function WorkspaceNotFound() {
  const { workspace } = useWorkspaceState();
  return <NotFound home={homePath(workspace)} />;
}
