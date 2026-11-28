import { CircleHelp, SlidersHorizontal, X } from "lucide-react";
import { startTour } from "@/components/tour";
import { Link, NavLink } from "react-router";
import { useRuntime } from "@/kernel/runtime";
import { cn } from "@/lib/utils";
import { primaryNav } from "./nav";
import { ProductMark, Wordmark } from "./ProductMark";

/** The course a path belongs to (`/course/:id` and anything under it), or null. */
export function courseOfPath(pathname: string): string | null {
  const match = /^\/course\/([^/?#]+)/.exec(pathname);
  if (!match || match[1] === "new") return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return match[1]!;
  }
}

/** `/library` → "library": the id the onboarding tour points at (`data-tour`). */
const tourId = (to: string): string => (to === "/" ? "home" : to.replace(/^\//, "").split("/")[0]!);

const row = "flex h-9 items-center gap-[11px] rounded-[7px] px-2.5 text-body font-medium whitespace-nowrap transition-colors";

/**
 * The sidebar's contents (design-approved.md §3): the mark and name, the destinations with icon and label, and a footer with
 * this device's status, Tour and Settings. No course list. The same contents fill the drawer below 1100 px.
 */
export function SidebarNav({ onNavigate, onClose }: { onNavigate?: () => void; onClose?: () => void }) {
  return (
    <div className="flex h-full flex-col gap-0.5 p-3">
      <div className="mb-3.5 flex h-9 items-center gap-2">
        <Link to="/" onClick={onNavigate} aria-label="Learning OS home" className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-[7px] px-1.5">
          <ProductMark />
          <Wordmark />
        </Link>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close menu" className="grid size-8 shrink-0 place-items-center rounded-[7px] text-ink-2 hover:bg-surface-2 hover:text-ink">
            <X aria-hidden="true" className="size-[17px]" />
          </button>
        )}
      </div>
      {primaryNav.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          data-tour={tourId(to)}
          className={({ isActive }) => cn(row, isActive ? "bg-surface-2 text-ink" : "text-ink-2 hover:bg-surface-2/70 hover:text-ink")}
        >
          <Icon aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={1.75} />
          <span>{label}</span>
        </NavLink>
      ))}
      <div className="flex-1" />
      <DeviceStatus />
      <div className="flex gap-1">
      <button
        type="button"
        onClick={() => {
          onNavigate?.();
          startTour();
        }}
        className="flex h-8 items-center gap-2 rounded-[7px] px-2.5 text-small text-ink-2 hover:bg-surface-2/70 hover:text-ink"
      >
        <CircleHelp aria-hidden="true" className="size-4" strokeWidth={1.75} />
        Tour
      </button>
      <NavLink
        to="/settings"
        onClick={onNavigate}
        className={({ isActive }) => cn("flex h-8 items-center gap-2 rounded-[7px] px-2.5 text-small", isActive ? "bg-surface-2 text-ink" : "text-ink-2 hover:bg-surface-2/70 hover:text-ink")}
      >
        <SlidersHorizontal aria-hidden="true" className="size-4" strokeWidth={1.75} />
        Settings
      </NavLink>
      </div>
    </div>
  );
}

const deviceCopy = {
  ready: { text: "Works offline on this device", dot: "bg-device" },
  downloadable: { text: "Offline tutoring not set up", dot: "bg-ink-2" },
  downloading: { text: "Setting up offline tutoring", dot: "bg-device" },
  unsupported: { text: "Cloud only in this browser", dot: "bg-cloud" },
  checking: { text: "Checking this device", dot: "bg-ink-2" },
} as const;

/** One quiet line: what offline tutoring is right now, from the Kernel runtime. */
function DeviceStatus() {
  const { device, downloadProgress } = useRuntime();
  const copy = deviceCopy[device];
  return (
    <div className="flex items-center gap-2 px-2.5 py-2" role="status">
      <span aria-hidden="true" className={cn("size-[7px] shrink-0 rounded-full", copy.dot)} />
      <span className="truncate text-caption text-ink-2">
        {device === "downloading" ? `${copy.text}, ${Math.round(downloadProgress * 100)}%` : copy.text}
      </span>
    </div>
  );
}

/** The sidebar from 1100 px up: 248 px on the page colour, beside the raised panel. Below that the top bar's menu opens the drawer. */
export function Rail() {
  return (
    <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-[248px] shrink-0 bg-paper min-[1100px]:block">
      <SidebarNav />
    </nav>
  );
}
