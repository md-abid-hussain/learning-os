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
import { Rail } from "./Rail";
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
    <div className="flex min-h-dvh bg-paper text-ink">
      <ClassPolicySync />
      <a
        href="#main"
        className="absolute left-4 top-4 z-50 -translate-y-20 rounded-control bg-ink px-4 py-2 text-paper focus:translate-y-0"
      >
        Skip to content
      </a>
      <Rail />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main id="main" tabIndex={-1} className="flex-1 px-4 pb-[calc(76px+2rem)] pt-6 outline-none sm:px-8 sm:pb-12 sm:pt-10">
          <div className="mx-auto w-full max-w-[1200px]">
            <Outlet />
          </div>
        </main>
      </div>
      <PhoneBar />
      <OmnibarOverlay />
      <Toaster />
    </div>
  );
}
