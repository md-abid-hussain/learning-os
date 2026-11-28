import { useEffect } from "react";
import { Outlet } from "react-router";
import { useSeed } from "@/data/hooks";
import { OmnibarOverlay } from "@/features/omnibar";
import { startJobNotifications } from "@/jobs/notify";
import { startJobs } from "@/jobs/runtime";
import { Toaster } from "@/components/ui/toaster";
import { takeJustCopied } from "@/auth/accounts";
import { toast } from "sonner";
import { ClassPolicySync } from "@/features/classroom/lib/ClassPolicySync";
import { useSyncOnStudyExit } from "@/sync/useSyncOnStudyExit";
import { PhoneBar } from "./PhoneBar";
import { useLocation } from "react-router";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { TourHost } from "@/components/tour";
import { setDrawerOpen, useDrawerOpen } from "./drawer";
import { Rail, SidebarNav } from "./Rail";
import { TopBar } from "./TopBar";
import { isOmnibarShortcut, openOmnibar } from "./omnibar";

/**
 * The app shell: rail (desktop and tablet), top bar, phone bar, and the routed page in `<main>`.
 * Pages render inside a 1200 px centred column (reading pages use `max-w-[720px]` themselves). Shared file: changes go through
 * small PRs flagged "shared" once Wave 1 starts (docs/redesign/build-plan.md §3).
 */
export function Shell() {
  useSeed();
  useSyncOnStudyExit();
  useEffect(() => {
    if (takeJustCopied()) toast.success("Your work from this device is now in your account.");
    startJobs();
    return startJobNotifications();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isOmnibarShortcut(e)) return;
      e.preventDefault();
      openOmnibar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex h-dvh overflow-hidden bg-paper text-ink">
      <ClassPolicySync />
      <a
        href="#main"
        className="absolute left-4 top-4 z-50 -translate-y-20 rounded-control bg-ink px-4 py-3 text-paper focus:translate-y-0"
      >
        Skip to content
      </a>
      <Rail />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-surface min-[1100px]:my-2 min-[1100px]:mr-2 min-[1100px]:rounded-[12px] min-[1100px]:border min-[1100px]:border-line">
        <TopBar />
        <main id="main" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(76px+2rem)] pt-6 outline-none sm:px-8 sm:pb-12 sm:pt-8">
          <div className="mx-auto w-full max-w-[1120px]">
            <Outlet />
          </div>
        </main>
      </div>
      <NavDrawer />
      <TourHost />
      <PhoneBar />
      <OmnibarOverlay />
      <Toaster />
    </div>
  );
}

/** Below 1100 px the sidebar is a drawer with labels (design-approved.md §3). It closes on navigation and when the window grows past 1100 px. */
function NavDrawer() {
  const open = useDrawerOpen();
  const { pathname } = useLocation();
  useEffect(() => setDrawerOpen(false), [pathname]);
  useEffect(() => {
    const wide = matchMedia("(min-width: 1100px)");
    const close = () => {
      if (wide.matches) setDrawerOpen(false);
    };
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);
  return (
    <Sheet open={open} onOpenChange={setDrawerOpen}>
      <SheetContent side="left" hideClose aria-describedby={undefined} className="w-[248px] gap-0 bg-paper p-0">
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <nav aria-label="Main" className="h-full">
          <SidebarNav onNavigate={() => setDrawerOpen(false)} onClose={() => setDrawerOpen(false)} />
        </nav>
      </SheetContent>
    </Sheet>
  );
}
