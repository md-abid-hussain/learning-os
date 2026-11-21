import { useState } from "react";
import { useNavigate } from "react-router";
import { Check, ChevronsUpDown, Link2, Plus } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useViewport } from "@/lib/platform";
import { cn } from "@/lib/utils";
import type { WorkspaceSummary } from "@/workspace/bootstrap";
import { buildDock, dockKind } from "./nav";
import { CreateWorkspaceDialog, JoinLinkDialog } from "./WorkspaceDialogs";

const SECTION: Record<WorkspaceSummary["type"], string> = {
  personal: "Personal",
  group: "Groups",
  org: "Organisations",
};
const ORDER: WorkspaceSummary["type"][] = ["personal", "group", "org"];

export const roleLabel = (role: string) => role.charAt(0).toUpperCase() + role.slice(1);

/** The workspace's initials in a rounded square: round is for people, square is for places. */
export function WorkspaceAvatar({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(/\s+/)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span aria-hidden className={cn("grid size-8 shrink-0 place-items-center rounded-md bg-primary-soft text-caption font-semibold text-primary-soft-foreground", className)}>
      {initials}
    </span>
  );
}

interface Props {
  current: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
}

/**
 * Shows which workspace and role you're in, and switches between them. Switching changes the data, not the
 * layout: it keeps the same app when the new role has it, otherwise opens the new role's first Dock item.
 * "Join with an invite link" and "Create a workspace" close the menu and open their dialogs; guests do not get them
 * (the rules keep guests out of groups).
 */
export function WorkspaceSwitcher({ current, workspaces }: Props) {
  const viewport = useViewport();
  const navigate = useNavigate();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialog, setDialog] = useState<"join" | "create" | null>(null);
  const { user } = useAuth();
  const canJoin = Boolean(user && !user.isAnonymous);
  const phone = viewport === "phone";

  const choose = (workspace: WorkspaceSummary) => {
    if (workspace.id === current.id) return;
    const dock = buildDock(dockKind(workspace.role, workspace.type));
    const segment = location.pathname.split("/")[3];
    const keeps = [...dock.main, ...dock.admin].find((app) => app.path.split("/")[0] === segment);
    navigate(`/w/${workspace.id}/${(keeps ?? dock.first).path}`);
  };

  const name = `Workspace: ${current.name}, ${roleLabel(current.role)}. Switch workspace`;
  const trigger = (
    <Button
      variant="ghost"
      aria-label={name}
      className="h-11 max-w-[min(18rem,40vw)] justify-start gap-2 px-2 text-left"
      onClick={phone ? () => setSheetOpen(true) : undefined}
    >
      <WorkspaceAvatar name={current.name} />
      <span className="min-w-0">
        <span className="block truncate text-body font-medium">{current.name}</span>
        {!phone && <span className="block truncate text-caption font-normal text-muted-foreground">{roleLabel(current.role)}</span>}
      </span>
      {!phone && <ChevronsUpDown aria-hidden className="ml-auto size-4 shrink-0 text-muted-foreground" />}
    </Button>
  );

  const sections = ORDER.map((type) => ({ type, items: workspaces.filter((workspace) => workspace.type === type) })).filter((section) => section.items.length > 0);

  if (phone) {
    return (
      <>
        {trigger}
        <Dialogs dialog={dialog} setDialog={setDialog} />
        <Drawer open={sheetOpen} onOpenChange={setSheetOpen}>
          <DrawerContent>
            <DrawerHeader className="text-left">
              <DrawerTitle className="font-display text-title-s">Workspaces</DrawerTitle>
              <DrawerDescription className="sr-only">Choose a workspace.</DrawerDescription>
            </DrawerHeader>
            <div className="max-h-[60dvh] space-y-3 overflow-y-auto px-2">
              {sections.map((section) => (
                <div key={section.type}>
                  <h3 className="px-3 pb-1 text-caption font-medium text-muted-foreground">{SECTION[section.type]}</h3>
                  <ul>
                    {section.items.map((workspace) => (
                      <li key={workspace.id}>
                        <button
                          type="button"
                          aria-current={workspace.id === current.id ? "true" : undefined}
                          onClick={() => {
                            setSheetOpen(false);
                            choose(workspace);
                          }}
                          className="flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <WorkspaceAvatar name={workspace.name} />
                          <span className="min-w-0 flex-1">
                            <span className="block text-body font-medium">{workspace.name}</span>
                            <span className="block text-caption text-muted-foreground">{roleLabel(workspace.role)}</span>
                          </span>
                          {workspace.id === current.id && (
                            <>
                              <Check aria-hidden className="size-4" />
                              <span className="sr-only">Current</span>
                            </>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            {canJoin && (
              <div className="space-y-1 px-2 pt-2">
                <button type="button" onClick={() => (setSheetOpen(false), setDialog("join"))} className="flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left text-body outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                  <Link2 aria-hidden className="size-4" />
                  Join with an invite link
                </button>
                <button type="button" onClick={() => (setSheetOpen(false), setDialog("create"))} className="flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left text-body outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                  <Plus aria-hidden className="size-4" />
                  Create a workspace
                </button>
              </div>
            )}
            <div className="px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <DrawerClose asChild>
                <Button variant="secondary" className="h-11 w-full">
                  Close
                </Button>
              </DrawerClose>
            </div>
          </DrawerContent>
        </Drawer>
      </>
    );
  }

  return (
    <>
    <Dialogs dialog={dialog} setDialog={setDialog} />
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" aria-label="Workspaces" className="w-72">
        {sections.map((section) => (
          <DropdownMenuGroup key={section.type}>
            <DropdownMenuLabel className="text-caption text-muted-foreground">{SECTION[section.type]}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={current.id} onValueChange={(id) => choose(section.items.find((workspace) => workspace.id === id)!)}>
              {section.items.map((workspace) => (
                <DropdownMenuRadioItem key={workspace.id} value={workspace.id} className="min-h-10 gap-3 pointer-coarse:min-h-11">
                  <WorkspaceAvatar name={workspace.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-medium">{workspace.name}</span>
                    <span className="block text-caption text-muted-foreground">{roleLabel(workspace.role)}</span>
                  </span>
                  {workspace.id === current.id && <span className="sr-only">Current</span>}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        ))}
        {canJoin && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setDialog("join")} className="min-h-10 gap-3 pointer-coarse:min-h-11">
              <Link2 aria-hidden />
              Join with an invite link
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDialog("create")} className="min-h-10 gap-3 pointer-coarse:min-h-11">
              <Plus aria-hidden />
              Create a workspace
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
    </>
  );
}

function Dialogs({ dialog, setDialog }: { dialog: "join" | "create" | null; setDialog(next: "join" | "create" | null): void }) {
  return (
    <>
      <JoinLinkDialog open={dialog === "join"} onOpenChange={(open) => setDialog(open ? "join" : null)} />
      <CreateWorkspaceDialog open={dialog === "create"} onOpenChange={(open) => setDialog(open ? "create" : null)} />
    </>
  );
}
