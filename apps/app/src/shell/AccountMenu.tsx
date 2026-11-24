import { Moon, Settings, Sun, UserRound } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Link } from "react-router";
import { useAuth } from "@/auth/AuthProvider";
import { MOTION_SETTINGS, useMotion, type MotionSetting } from "@/lib/motion";
import { useTheme, type Theme } from "@/lib/theme";

const motionLabels: Record<MotionSetting, string> = { full: "Full", reduced: "Reduced", off: "Off" };
const itemClass =
  "flex h-10 cursor-default items-center gap-2.5 rounded-control px-3 text-small outline-none data-[highlighted]:bg-surface-2";

/** Account menu: who is signed in, the Motion setting (Full, Reduced, Off), theme and Settings. */
export function AccountMenu() {
  const { status, isGuest, error } = useAuth();
  const { setting, setSetting, level } = useMotion();
  const { theme, setTheme } = useTheme();
  const who = status === "ready" ? (isGuest ? "Guest" : "Signed in") : status === "unconfigured" ? "Local only" : status === "error" ? "Sign-in failed" : "Signing in…";

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        aria-label={`Account menu, ${who}`}
        className="grid size-10 place-items-center rounded-full bg-surface-2 text-ink-2 transition-colors hover:text-ink"
      >
        <UserRound aria-hidden="true" className="size-5" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className="z-50 w-64 rounded-card border border-line bg-surface p-1.5 shadow-float data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <div className="px-3 pb-2 pt-1.5">
            <div className="text-body font-semibold">{who}</div>
            <div className="text-small text-ink-2">
              {status === "unconfigured" ? "Firebase is not configured; everything stays on this device." : error ?? "Your notes stay on this device first."}
            </div>
          </div>
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Label className="px-3 pb-1 pt-2 text-caption font-medium tracking-[0.06em] text-ink-2">
            MOTION{level !== setting ? ` · ${motionLabels[level].toUpperCase()} (SYSTEM)` : ""}
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={setting} onValueChange={(v) => setSetting(v as MotionSetting)}>
            {MOTION_SETTINGS.map((s) => (
              <DropdownMenu.RadioItem key={s} value={s} className={`${itemClass} justify-between data-[state=checked]:font-semibold`}>
                {motionLabels[s]}
                <DropdownMenu.ItemIndicator aria-hidden="true" className="size-2 rounded-full bg-ink" />
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Label className="px-3 pb-1 pt-2 text-caption font-medium tracking-[0.06em] text-ink-2">THEME</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={theme} onValueChange={(v) => setTheme(v as Theme)}>
            <DropdownMenu.RadioItem value="light" className={`${itemClass} justify-between data-[state=checked]:font-semibold`}>
              <span className="flex items-center gap-2.5"><Sun aria-hidden="true" className="size-4" />Light</span>
              <DropdownMenu.ItemIndicator aria-hidden="true" className="size-2 rounded-full bg-ink" />
            </DropdownMenu.RadioItem>
            <DropdownMenu.RadioItem value="dark" className={`${itemClass} justify-between data-[state=checked]:font-semibold`}>
              <span className="flex items-center gap-2.5"><Moon aria-hidden="true" className="size-4" />Dark</span>
              <DropdownMenu.ItemIndicator aria-hidden="true" className="size-2 rounded-full bg-ink" />
            </DropdownMenu.RadioItem>
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Item asChild className={itemClass}>
            <Link to="/settings">
              <Settings aria-hidden="true" className="size-4" />
              Settings
            </Link>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
