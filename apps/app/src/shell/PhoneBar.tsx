import { Mic } from "lucide-react";
import { NavLink } from "react-router";
import { cn } from "@/lib/utils";
import { primaryNav } from "./nav";
import { openOmnibar } from "./omnibar";

/** Phone bottom bar: four destinations and a centre mic button that opens the omnibar with voice ready. Phones only (under 768 px). */
export function PhoneBar() {
  const [first, second, third, fourth] = primaryNav;
  const items = [first, second, third, fourth].filter((i): i is NonNullable<typeof i> => Boolean(i));
  const link = (item: (typeof items)[number]) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.end}
      viewTransition
      className={({ isActive }) =>
        cn("flex min-h-11 min-w-14 flex-col items-center justify-center gap-1 text-caption text-ink-2", isActive && "font-semibold text-ink")
      }
    >
      <item.icon aria-hidden="true" className="size-[22px]" />
      {item.short ?? item.label}
    </NavLink>
  );
  return (
    <nav
      aria-label="Main"
      className="touch-44 fixed inset-x-0 bottom-0 z-30 flex h-[76px] items-center justify-around border-t border-line bg-surface px-2 pb-[env(safe-area-inset-bottom)] sm:hidden"
    >
      {items.slice(0, 2).map(link)}
      <button
        type="button"
        aria-label="Ask with your voice"
        onClick={() => openOmnibar({ voice: true })}
        className="-mt-8 grid size-[60px] place-items-center rounded-full text-white shadow-[0_8px_24px_rgb(67_56_202/0.35)] transition-transform active:scale-95"
        style={{ background: "var(--signal)" }}
      >
        <Mic aria-hidden="true" className="size-[26px]" />
      </button>
      {items.slice(2).map(link)}
    </nav>
  );
}
