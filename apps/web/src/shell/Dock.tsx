import { useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { Ellipsis, Settings } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import { ProductMark } from "./ProductMark";
import type { Dock, DockApp } from "./nav";

/** Windows 860 px tall or less (and 600 px wide or more) hide the dense Dock's labels; names stay as text and tooltips. */
const DENSE_HIDE = "[@media(max-height:860px)_and_(min-width:600px)]:sr-only";
const DENSE_TOOLTIP_HIDE = "[@media(min-height:861px)]:hidden";

interface DockProps {
  dock: Dock;
  workspaceId: string;
}

function DockLink({ app, workspaceId, dense }: { app: DockApp; workspaceId: string; dense: boolean }) {
  const to = `/w/${workspaceId}/${app.path}`;
  const { pathname } = useLocation();
  // The Pack Builder's path has a child segment; match on the app's first segment so deeper routes keep it current.
  const current = pathname.startsWith(`/w/${workspaceId}/${app.path.split("/")[0]}`);
  return (
    <SidebarMenuItem>
      <Tooltip>
        <TooltipTrigger asChild>
          <SidebarMenuButton
            asChild
            isActive={current}
            className="relative h-auto min-h-11 flex-col gap-1 rounded-md px-1 py-2 text-caption font-medium [&>span:last-child]:overflow-visible [&>span:last-child]:text-clip [&>span:last-child]:whitespace-normal [&>svg]:size-5"
          >
            <NavLink to={to} aria-current={current ? "page" : undefined}>
              <app.icon aria-hidden strokeWidth={1.75} />
              <span className={cn("text-center leading-tight", dense && DENSE_HIDE)}>{app.label}</span>
            </NavLink>
          </SidebarMenuButton>
        </TooltipTrigger>
        <TooltipContent side="right" className={dense ? DENSE_TOOLTIP_HIDE : "hidden"}>
          {app.label}
        </TooltipContent>
      </Tooltip>
    </SidebarMenuItem>
  );
}

/**
 * The desktop and tablet Dock: a left rail, 84 px, built on the shadcn Sidebar (never collapsed). Roles add
 * apps; they never reorder them. Owners and Admins see the teacher set, a separator, then the admin set.
 */
export function DesktopDock({ dock, workspaceId }: DockProps) {
  const dense = dock.admin.length > 0;
  const { pathname } = useLocation();
  const settingsCurrent = pathname.startsWith("/settings");
  return (
    <Sidebar collapsible="none" className="h-full overflow-x-hidden overflow-y-auto border-r">
      <SidebarHeader className="items-center p-2">
        <Link
          to={`/w/${workspaceId}/${dock.first.path}`}
          aria-label="Home"
          className="grid size-11 place-items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar"
        >
          <ProductMark className="size-8" />
        </Link>
      </SidebarHeader>
      <SidebarContent className="overflow-x-hidden">
        <nav aria-label="Apps" className="flex flex-1 flex-col px-1.5">
          <SidebarMenu>
            {dock.main.map((app) => (
              <DockLink key={app.id} app={app} workspaceId={workspaceId} dense={dense} />
            ))}
          </SidebarMenu>
          {dock.admin.length > 0 && (
            <>
              <SidebarSeparator role="separator" className="my-2" />
              <SidebarMenu>
                {dock.admin.map((app) => (
                  <DockLink key={app.id} app={app} workspaceId={workspaceId} dense={dense} />
                ))}
              </SidebarMenu>
            </>
          )}
        </nav>
      </SidebarContent>
      <SidebarFooter className="px-1.5 pb-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <Tooltip>
              <TooltipTrigger asChild>
                <SidebarMenuButton asChild isActive={settingsCurrent} className="relative h-auto min-h-11 flex-col gap-1 rounded-md px-1 py-2 text-caption font-medium [&>span:last-child]:overflow-visible [&>span:last-child]:text-clip [&>span:last-child]:whitespace-normal [&>svg]:size-5">
                  <NavLink to="/settings/device" aria-current={settingsCurrent ? "page" : undefined}>
                    <Settings aria-hidden strokeWidth={1.75} />
                    <span className={cn(dense && DENSE_HIDE)}>Settings</span>
                  </NavLink>
                </SidebarMenuButton>
              </TooltipTrigger>
              <TooltipContent side="right" className={dense ? DENSE_TOOLTIP_HIDE : "hidden"}>
                Settings
              </TooltipContent>
            </Tooltip>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

/** The phone Dock: a bottom bar of four apps and More, clear of the home indicator. */
export function PhoneDock({ dock, workspaceId }: DockProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const { pathname } = useLocation();
  const item = "flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-md px-1 text-caption font-medium text-sidebar-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
  return (
    <>
      <nav
        aria-label="Apps"
        className="flex border-t bg-sidebar pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
      >
        {dock.bar.map((app) => {
          const current = pathname.startsWith(`/w/${workspaceId}/${app.path.split("/")[0]}`);
          return (
            <NavLink
              key={app.id}
              to={`/w/${workspaceId}/${app.path}`}
              aria-current={current ? "page" : undefined}
              aria-label={app.label}
              className={cn(item, current && "bg-sidebar-accent text-sidebar-accent-foreground")}
            >
              <app.icon aria-hidden className="size-5" strokeWidth={1.75} />
              {app.short ?? app.label}
            </NavLink>
          );
        })}
        <button type="button" className={item} aria-haspopup="dialog" onClick={() => setMoreOpen(true)}>
          <Ellipsis aria-hidden className="size-5" strokeWidth={1.75} />
          More
        </button>
      </nav>

      <Drawer open={moreOpen} onOpenChange={setMoreOpen}>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-display text-title-s">More</DrawerTitle>
            <DrawerDescription className="sr-only">The rest of your apps, and Settings.</DrawerDescription>
          </DrawerHeader>
          <ul className="px-2">
            {dock.more.map((app) => (
              <li key={app.id}>
                <Link
                  to={`/w/${workspaceId}/${app.path}`}
                  onClick={() => setMoreOpen(false)}
                  className="flex min-h-12 items-center gap-3 rounded-md px-3 text-body outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <app.icon aria-hidden className="size-5" strokeWidth={1.75} />
                  {app.label}
                </Link>
              </li>
            ))}
            <li>
              <Link
                to="/settings/device"
                onClick={() => setMoreOpen(false)}
                className="flex min-h-12 items-center gap-3 rounded-md px-3 text-body outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Settings aria-hidden className="size-5" strokeWidth={1.75} />
                Settings
              </Link>
            </li>
          </ul>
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
