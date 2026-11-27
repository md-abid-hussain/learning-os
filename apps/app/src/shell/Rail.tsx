import { Link, NavLink, useLocation } from "react-router";
import { useRuntime } from "@/kernel/runtime";
import { cn } from "@/lib/utils";
import { withoutModelTier } from "@/lib/modelTier";
import { useCourses } from "@/data/hooks";
import { primaryNav } from "./nav";
import { ProductMark, Wordmark } from "./ProductMark";

const toneDot = { device: "bg-device", cloud: "bg-cloud", warn: "bg-warn" } as const;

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

const item = "flex h-11 items-center gap-3 rounded-[10px] px-3.5 text-body text-ink-2 transition-colors hover:bg-surface-2/60 hover:text-ink";
const active = "bg-surface-2 font-semibold text-ink hover:bg-surface-2";

/** Left rail: icons only from 768 px, with labels from 1280 px (design-direction §4). Hidden on phones, where the bottom bar takes over. */
export function Rail() {
  const courses = useCourses() ?? [];
  const current = courseOfPath(useLocation().pathname);
  return (
    <nav
      aria-label="Main"
      className="touch-44 sticky top-0 hidden h-dvh shrink-0 flex-col gap-1.5 border-r border-line bg-paper px-3 py-6 sm:flex min-[1280px]:px-4"
      style={{ width: "var(--rail-w)" }}
    >
      <NavLink to="/" className="mb-5 flex items-center gap-2.5 px-2.5 min-[1280px]:px-3.5" aria-label="Learning OS home">
        <ProductMark />
        <Wordmark className="hidden min-[1280px]:inline-flex" />
      </NavLink>
      {primaryNav.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          viewTransition
          title={label}
          className={({ isActive }) =>
            cn(item, "max-[1279px]:justify-center max-[1279px]:px-0", isActive && active)
          }
        >
          <Icon aria-hidden="true" className="size-5 shrink-0" />
          <span className="hidden min-[1280px]:inline">{label}</span>
          <span className="sr-only min-[1280px]:hidden">{label}</span>
        </NavLink>
      ))}

      <div className="mt-7 hidden min-[1280px]:block">
        <div className="px-3.5 pb-1 text-caption font-medium tracking-[0.06em] text-ink-2">COURSES</div>
        <ul className="flex flex-col gap-1.5">
          {courses.map((c) => {
            const on = c.id === current;
            return (
              <li key={c.id}>
                <Link to={`/course/${encodeURIComponent(c.id)}`} viewTransition aria-current={on ? "page" : undefined} className={cn(item, on && active)}>
                  <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", toneDot[c.tone])} />
                  <span className="truncate">{withoutModelTier(c.title)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex-1" />
      <DeviceStatusCard />
    </nav>
  );
}

const deviceCopy = {
  ready: { text: "Ready on this device", tone: "text-device" },
  downloadable: { text: "Not set up yet", tone: "text-ink" },
  downloading: { text: "Setting up…", tone: "text-device" },
  unsupported: { text: "Cloud only in this browser", tone: "text-ink-2" },
  checking: { text: "Checking…", tone: "text-ink-2" },
} as const;

/** What offline tutoring is right now, from the Kernel runtime: it opens the same sheet as the route control. */
function DeviceStatusCard() {
  const { device, downloadProgress } = useRuntime();
  const copy = deviceCopy[device];
  return (
    <div className="hidden rounded-card border border-line bg-surface p-3.5 min-[1280px]:block">
      <div className="text-small text-ink-2">Offline tutoring</div>
      <div className={cn("mt-1 text-body font-semibold", copy.tone)}>
        {device === "downloading" ? `Setting up ${Math.round(downloadProgress * 100)}%` : copy.text}
      </div>
    </div>
  );
}
