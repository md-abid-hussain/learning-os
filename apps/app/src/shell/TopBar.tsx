import { Search } from "lucide-react";
import { useLocation } from "react-router";
import { RouteControl } from "@/features/route/RouteControl";
import { AccountMenu } from "./AccountMenu";
import { JobsTray } from "./JobsTray";
import { openOmnibar } from "./omnibar";
import { ProductMark, Wordmark } from "./ProductMark";

const shortcut = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";

/** Top bar: ask anything on the left, then jobs, the route control and the account. */
export function TopBar() {
  // Home has its own big ask box, so the top bar's is left out there (the shortcut still works).
  const onHome = useLocation().pathname === "/";
  return (
    <header className="touch-44 sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-paper/90 px-3 backdrop-blur sm:gap-3 sm:px-6">
      <span className="flex items-center gap-2 sm:hidden" aria-label="Learning OS">
        <ProductMark className="size-7" />
        <Wordmark className="max-[374px]:hidden" />
      </span>
      {!onHome && (
        <button
          type="button"
          onClick={() => openOmnibar()}
          className="hidden h-9 w-[min(420px,42vw)] items-center gap-2.5 rounded-control border border-line bg-surface px-3 text-small text-ink-2 transition-colors hover:border-ink-2/50 hover:text-ink sm:flex"
        >
          <Search aria-hidden="true" className="size-4" />
          <span className="min-w-0 flex-1 truncate whitespace-nowrap text-left">Ask anything</span>
          <kbd className="hidden rounded-[5px] border border-line bg-surface-2 px-1.5 font-sans text-caption font-medium text-ink-2 lg:inline">{shortcut}</kbd>
        </button>
      )}
      <div className="flex-1" />
      <JobsTray />
      <RouteControl />
      <AccountMenu />
    </header>
  );
}
