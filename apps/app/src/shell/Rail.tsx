import { Link, NavLink, useLocation } from "react-router";
import { useRuntime } from "@/kernel/runtime";
import { cn } from "@/lib/utils";
import { withoutModelTier } from "@/lib/modelTier";
import { useCourses } from "@/data/hooks";
import { primaryNav } from "./nav";
import { ProductMark, Wordmark } from "./ProductMark";

/** The course a path belongs to (`/course/:id` and anything under it), or null. Exactly one course item is active at a time. */
export function courseOfPath(pathname: string): string | null {
  const match = /^\/course\/([^/?#]+)/.exec(pathname);
  if (!match || match[1] === "new") return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return match[1]!;
  }
}

/* Nov 28 redesign §12: a dense tool sidebar. 14 px labels, 36 px rows, and the active row is "highlighted" with the marker. */
const item = "relative flex h-9 items-center gap-2.5 rounded-control px-2.5 text-small font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink";
const active = "bg-mark-soft text-ink shadow-[inset_3px_0_0_var(--mark)] hover:bg-mark-soft";

/** Left rail: icons only from 768 px, with labels from 1280 px. Hidden on phones, where the bottom bar takes over. */
export function Rail() {
  const courses = useCourses() ?? [];
  const current = courseOfPath(useLocation().pathname);
  return (
    <nav
      aria-label="Main"
      className="touch-44 sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-paper px-2.5 pb-4 pt-4 sm:flex min-[1280px]:px-3"
      style={{ width: "var(--rail-w)" }}
    >
      <NavLink to="/" className="mb-5 flex h-9 items-center gap-2.5 rounded-control px-1.5 max-[1279px]:justify-center" aria-label="Learning OS home">
        <ProductMark />
        <Wordmark className="hidden min-[1280px]:inline-flex" />
      </NavLink>
      <div className="flex flex-col gap-0.5">
        {primaryNav.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            viewTransition
            title={label}
            className={({ isActive }) => cn(item, "max-[1279px]:justify-center max-[1279px]:px-0", isActive && active)}
          >
            <Icon aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={1.75} />
            <span className="hidden min-[1280px]:inline">{label}</span>
            <span className="sr-only min-[1280px]:hidden">{label}</span>
          </NavLink>
        ))}
      </div>

      {courses.length > 0 && (
        <div className="mt-6 hidden min-h-0 flex-col min-[1280px]:flex">
          <div className="flex items-center justify-between px-2.5 pb-1.5">
            <span className="text-caption font-semibold text-ink-2">Courses</span>
            <Link to="/course/new" className="rounded-[6px] px-1.5 text-caption font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
              New
            </Link>
          </div>
          <ul className="flex min-h-0 flex-col gap-0.5 overflow-y-auto">
            {courses.map((c) => {
              const on = c.id === current;
              const title = withoutModelTier(c.title);
              return (
                <li key={c.id}>
                  <Link to={`/course/${encodeURIComponent(c.id)}`} viewTransition aria-current={on ? "page" : undefined} className={cn(item, on && active)}>
                    <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-[5px] bg-surface-2 text-[11px] font-semibold text-ink-2">
                      {title.trim().charAt(0).toUpperCase() || "·"}
                    </span>
                    <span className="truncate">{title}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="flex-1" />
      <DeviceStatus />
    </nav>
  );
}

const deviceCopy = {
  ready: { text: "Ready on this device", dot: "bg-device" },
  downloadable: { text: "Not set up yet", dot: "bg-ink-2" },
  downloading: { text: "Setting up", dot: "bg-device" },
  unsupported: { text: "Cloud only in this browser", dot: "bg-cloud" },
  checking: { text: "Checking", dot: "bg-ink-2" },
} as const;

/** What offline tutoring is right now, from the Kernel runtime: one quiet line, not a card. */
function DeviceStatus() {
  const { device, downloadProgress } = useRuntime();
  const copy = deviceCopy[device];
  return (
    <div className="hidden items-start gap-2.5 rounded-control px-2.5 py-2 min-[1280px]:flex">
      <span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 rounded-full", copy.dot)} />
      <div className="min-w-0">
        <div className="text-caption text-ink-2">Offline tutoring</div>
        <div className="text-small font-medium text-ink">
          {device === "downloading" ? `Setting up, ${Math.round(downloadProgress * 100)}%` : copy.text}
        </div>
      </div>
    </div>
  );
}
