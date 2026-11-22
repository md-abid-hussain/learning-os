import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { Camera, FlaskConical, Hammer, Monitor, Download } from "lucide-react";
import { deviceView } from "@/ai/deviceView";
import { prepareDevice, useRuntime } from "@/ai/runtime";
import { useAuth } from "@/auth/AuthProvider";
import { TraceDrawerProvider } from "@/components/ai/TraceDrawer";
import { SidebarProvider } from "@/components/ui/sidebar";
import { isPhoneDevice, useViewport } from "@/lib/platform";
import { useOverlay } from "@/lib/useOverlay";
import { useStudyDeps } from "@/study/useStudyDeps";
import { DEV_ROUTES } from "@/routes/dev";
import { CommandPalette, type PaletteItem } from "./CommandPalette";
import { DesktopDock, PhoneDock } from "./Dock";
import { StatusBar } from "./StatusBar";
import { GuestSignOutDialog } from "./GuestSignOutDialog";
import { UpgradeDialog } from "./UpgradeDialog";
import { loadCatalog } from "./loadCatalog";
import { useWorkspace } from "./WorkspaceContext";
import { PolicySync } from "@/workspace/PolicySync";

let lastPath: string | null = null;

/**
 * The one shell for every role: skip link and the shared live region first, then the StatusBar across the
 * top, the Dock (a rail, or a bottom bar on a phone), and the Stage, the only `main`. The Stage is a size
 * container: screens respond to its width, not the window's.
 */
export function Shell({ children, showDock = true }: { children: ReactNode; showDock?: boolean }) {
  const { workspace, workspaces, dock, admin, personalId } = useWorkspace();
  const auth = useAuth();
  const runtime = useRuntime();
  const viewport = useViewport();
  const account = useOverlay("account", "create");
  const phone = viewport === "phone";
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const view = deviceView(runtime);
  const studyDeps = useStudyDeps();
  const paletteCatalog = useCallback(() => loadCatalog(workspace.id, studyDeps), [workspace.id, studyDeps]);

  const items = useMemo<PaletteItem[]>(() => {
    const base = `/w/${workspace.id}`;
    const go: PaletteItem[] = [...dock.main, ...dock.admin].map((app) => ({
      id: `app-${app.id}`,
      group: "Go to",
      label: app.label,
      hint: "App",
      icon: app.icon,
      to: `${base}/${app.path}`,
    }));
    go.push({ id: "settings-device", group: "Go to", label: "This device", hint: "Settings", icon: Monitor, keywords: ["offline", "model", "download"], to: "/settings/device" });

    const doing: PaletteItem[] = [];
    if (view === "not-set-up" && !isPhoneDevice) {
      doing.push({ id: "setup-offline", group: "Do", label: "Set up offline tutoring", icon: Download, keywords: ["download", "model", "device"], run: () => void prepareDevice() });
    }
    doing.push({ id: "add-notes", group: "Do", label: "Add your own notes", icon: Hammer, keywords: ["pack", "sources", "upload"], to: `/w/${personalId}/builder/new` });
    if (dock.kind === "learner") {
      doing.push({ id: "snap", group: "Do", label: "Snap a question", icon: Camera, keywords: ["photo", "solve"], to: `${base}/snap` });
    }
    if (DEV_ROUTES) {
      doing.push({ id: "kernel-lab", group: "Do", label: "Open Kernel lab", hint: "Developer", icon: FlaskConical, keywords: ["test", "prompt", "trace"], to: `${base}/dev/kernel` });
      doing.push({ id: "pack-builder-lab", group: "Do", label: "Open Pack Builder lab", hint: "Developer", icon: FlaskConical, keywords: ["pack", "build", "pdf", "export"], to: `${base}/dev/pack-builder` });
    }
    return [...doing, ...go];
  }, [workspace.id, dock, view, personalId]);

  // After navigating to another page, focus lands on its heading so a keyboard or screen-reader user starts there.
  // The first load and overlay-only changes (?palette=1) keep focus where it is.
  const { pathname } = useLocation();
  useEffect(() => {
    // Each route renders its own Shell, so the last path is kept outside the component to survive that remount.
    const changed = lastPath !== null && lastPath !== pathname;
    lastPath = pathname;
    if (changed) setTimeout(() => document.querySelector<HTMLElement>("#stage h1")?.focus(), 0);
  }, [pathname]);

  const focusStage = (event: React.MouseEvent) => {
    event.preventDefault();
    document.getElementById("stage")?.focus();
  };

  return (
    <TraceDrawerProvider admin={admin}>
      <PolicySync />
      <SidebarProvider style={{ "--sidebar-width": "84px" } as React.CSSProperties} className="min-h-0">
        <a
          href="#stage"
          onClick={focusStage}
          className="sr-only z-[100] rounded-md bg-primary px-4 py-2 text-body font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          Skip to content
        </a>
        <div id="sr-status" role="status" aria-live="polite" className="sr-only" />

        <div
          className={
            phone
              ? `grid h-dvh w-full grid-cols-1 ${showDock ? "grid-rows-[auto_minmax(0,1fr)_auto]" : "grid-rows-[auto_minmax(0,1fr)]"}`
              : showDock
                ? "grid h-dvh w-full grid-cols-[84px_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)]"
                : "grid h-dvh w-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)]"
          }
        >
          <StatusBar
            workspace={workspace}
            workspaces={workspaces}
            user={auth.user!}
            onCreateAccount={() => account.setOpen(true)}
            onSignOut={() => (auth.user?.isAnonymous ? setConfirmSignOut(true) : void auth.signOutUser())}
          />
          {showDock && !phone && (
            <div className="row-start-2 min-h-0">
              <DesktopDock dock={dock} workspaceId={workspace.id} />
            </div>
          )}
          <main id="stage" tabIndex={-1} className="@container/stage min-h-0 min-w-0 overflow-y-auto bg-background outline-none">
            {children}
          </main>
          {showDock && phone && <PhoneDock dock={dock} workspaceId={workspace.id} />}
        </div>

        <CommandPalette items={items} loadCatalog={paletteCatalog} workspaceId={workspace.id} hasTeacherTests={dock.kind === "learner" && workspace.type !== "personal"} />
        <UpgradeDialog />
        <GuestSignOutDialog
          open={confirmSignOut}
          onOpenChange={setConfirmSignOut}
          onCreateAccount={() => {
            setConfirmSignOut(false);
            account.setOpen(true);
          }}
          onSignOut={() => {
            setConfirmSignOut(false);
            void auth.signOutUser();
          }}
        />
      </SidebarProvider>
    </TraceDrawerProvider>
  );
}
