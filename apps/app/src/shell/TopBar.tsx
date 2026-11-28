import { ChevronRight, Menu, Search } from "lucide-react";
import { Link, useLocation } from "react-router";
import { RouteControl } from "@/features/route/RouteControl";
import { usePageTitle } from "@/lib/useTitle";
import { AccountMenu } from "./AccountMenu";
import { setDrawerOpen } from "./drawer";
import { JobsTray } from "./JobsTray";
import { openOmnibar } from "./omnibar";

const shortcut = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";

/**
 * The top bar inside the panel (design-approved.md §3), 52 px: the menu button below 1100 px, the crumb and title (they
 * truncate, never wrap), Ask anything (from 900 px, not on Home, which has its own), Jobs, the route control, the account.
 */
export function TopBar() {
  const onHome = useLocation().pathname === "/";
  const { title, crumb, crumbTo } = usePageTitle();
  return (
    <header className="relative z-20 flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line bg-surface pl-3 pr-3 min-[1100px]:pl-4">
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        aria-label="Open menu"
        className="grid size-8 shrink-0 place-items-center rounded-[7px] text-ink hover:bg-surface-2 min-[1100px]:hidden"
      >
        <Menu aria-hidden="true" className="size-[18px]" />
      </button>
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden whitespace-nowrap text-body font-medium">
        {crumb && (
          <>
            {crumbTo ? (
              <Link to={crumbTo} className="min-w-0 shrink truncate text-ink-2 hover:text-ink">
                {crumb}
              </Link>
            ) : (
              <span className="min-w-0 shrink truncate text-ink-2">{crumb}</span>
            )}
            <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-ink-2" />
          </>
        )}
        <span className="min-w-0 shrink truncate">{title || "Home"}</span>
      </div>
      {!onHome && (
        <button
          type="button"
          onClick={() => openOmnibar()}
          className="hidden h-8 min-w-[150px] max-w-[300px] flex-[0_1_300px] items-center gap-2 overflow-hidden rounded-[8px] border border-line bg-surface-2 pl-2.5 pr-1.5 text-small text-ink-2 transition-colors hover:text-ink min-[900px]:flex"
        >
          <Search aria-hidden="true" className="size-[15px] shrink-0" />
          <span className="min-w-0 flex-1 truncate text-left">Ask anything</span>
          <kbd className="h-5 shrink-0 rounded-[5px] border border-line bg-surface px-1.5 font-sans text-[11px] leading-[18px]">{shortcut}</kbd>
        </button>
      )}
      <JobsTray />
      <span data-tour="route" className="inline-flex shrink-0">
        <RouteControl />
      </span>
      <AccountMenu />
    </header>
  );
}
