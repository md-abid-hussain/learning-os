import { Link, useLocation } from "react-router";
import { CircleCheck } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PackTab {
  label: string;
  to: string;
  /** The tab is current on every path that starts with this (Learn is current on any concept). */
  match: string;
  /** A count shown after the label: "36" questions, "7 due". */
  count?: string;
  exact?: boolean;
}

/**
 * The pack's route tabs: links in a nav (never role="tab"), the current one marked with aria-current="page".
 * Each tab is a route, so Back returns to the previous one.
 */
export function PackTabs({ title, tabs, className }: { title: string; tabs: PackTab[]; className?: string }) {
  const { pathname } = useLocation();
  return (
    <nav aria-label={`${title} sections`} className={cn("-mx-1 overflow-x-auto overflow-y-hidden px-1 py-1", className)}>
      <ul className="flex min-w-max gap-1 border-b">
        {tabs.map((tab) => {
          const current = tab.exact ? pathname === tab.match || pathname === `${tab.match}/` : pathname.startsWith(tab.match);
          return (
            <li key={tab.label}>
              <Link
                to={tab.to}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-body font-medium outline-none transition-colors pointer-coarse:min-h-11",
                  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  current ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
                {tab.count && <span className="text-caption tabular-nums text-muted-foreground">{tab.count}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** "Available offline": every pack on this device has been downloaded, so every pack has the tick. */
export function OfflineTick({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-caption text-success", className)}>
      <CircleCheck aria-hidden className="size-3.5" />
      Available offline
    </span>
  );
}
