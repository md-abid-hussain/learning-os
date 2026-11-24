import { Search } from "lucide-react";
import { RouteControl } from "@/features/route/RouteControl";
import { AccountMenu } from "./AccountMenu";
import { JobsTray } from "./JobsTray";
import { openOmnibar } from "./omnibar";
import { ProductMark, Wordmark } from "./ProductMark";

/** Top bar. Route control, jobs tray and account menu are always on screen. */
export function TopBar() {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-paper/90 px-4 backdrop-blur sm:h-16 sm:gap-4 sm:px-8">
      <span className="flex items-center gap-2 sm:hidden" aria-label="Learning OS">
        <ProductMark className="size-7" />
        <Wordmark className="[&>span:first-child]:text-[21px]" />
      </span>
      <button
        type="button"
        onClick={() => openOmnibar()}
        className="hidden h-10 w-[min(360px,40vw)] items-center gap-2.5 rounded-control border border-line bg-surface px-3.5 text-small text-ink-2 transition-colors hover:border-ink-2 sm:flex"
      >
        <Search aria-hidden="true" className="size-4" />
        <span className="flex-1 text-left">Ask or add anything</span>
        <kbd className="rounded-md border border-line px-1.5 font-mono text-caption">⌘K</kbd>
      </button>
      <div className="flex-1" />
      <div className="hidden sm:block">
        <JobsTray />
      </div>
      <RouteControl />
      <div className="hidden sm:block">
        <AccountMenu />
      </div>
    </header>
  );
}
