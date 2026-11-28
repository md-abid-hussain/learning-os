import { Moon, Sun } from "lucide-react";
import { Link } from "react-router";
import { useAuth } from "@/auth/AuthProvider";
import { MOTION_SETTINGS, useMotion, type MotionSetting } from "@/lib/motion";
import { useTheme, type Theme } from "@/lib/theme";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";

const motionHelp: Record<MotionSetting, string> = {
  full: "Springs, reveals, the route beam and streamed text.",
  reduced: "Short fades only. No movement, blur or loops.",
  off: "Everything appears at once.",
};
const motionLabel: Record<MotionSetting, string> = { full: "Full", reduced: "Reduced", off: "Off" };

function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: React.ReactNode }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex shrink-0 rounded-[8px] bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[6px] px-3 text-small font-medium text-ink-2",
            value === o.value && "bg-surface text-ink shadow-[0_1px_2px_rgb(16_17_20/.08)]",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

const row = "flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 min-h-[56px]";
const action = "ml-auto inline-flex h-8 shrink-0 items-center rounded-[8px] border border-line bg-surface px-3 text-small font-medium hover:bg-surface-2";

/** Settings: one panel of rows (design-approved §4). Packages add their own rows. */
export function Component() {
  useTitle("Settings");
  const { setting, setSetting, level } = useMotion();
  const { theme, setTheme } = useTheme();
  const { status, isGuest } = useAuth();
  return (
    <div className="flex max-w-[720px] flex-col gap-6">
      <h1 className="text-h1">Settings</h1>
      <div className="divide-y divide-line rounded-[12px] border border-line bg-surface">
        <section aria-labelledby="motion-h" className={row}>
          <div className="min-w-0 flex-[1_1_260px]">
            <h2 id="motion-h" className="text-body font-medium">Motion</h2>
            <p className="text-caption text-ink-2">{motionHelp[setting]}</p>
            {level !== setting && <p className="text-caption text-ink-2">Your system asks for reduced motion, so Learning OS is using {motionLabel[level].toLowerCase()} motion.</p>}
          </div>
          <div className="ml-auto">
            <Segmented label="Motion" value={setting} onChange={setSetting} options={MOTION_SETTINGS.map((s) => ({ value: s, label: motionLabel[s] }))} />
          </div>
        </section>

        <section aria-labelledby="theme-h" className={row}>
          <h2 id="theme-h" className="min-w-0 flex-[1_1_260px] text-body font-medium">Theme</h2>
          <div className="ml-auto">
            <Segmented<Theme>
              label="Theme"
              value={theme}
              onChange={setTheme}
              options={[
                { value: "light", label: "Light", icon: <Sun aria-hidden="true" className="size-3.5" /> },
                { value: "dark", label: "Dark", icon: <Moon aria-hidden="true" className="size-3.5" /> },
              ]}
            />
          </div>
        </section>

        <section aria-labelledby="dc-h" className={row}>
          <div className="min-w-0 flex-[1_1_260px]">
            <h2 id="dc-h" className="text-body font-medium">Device and cloud</h2>
            <p className="text-caption text-ink-2">Usage, a side-by-side run, a benchmark, and whether this device can tutor offline.</p>
          </div>
          <Link to="/settings/device" className={action}>
            Open
          </Link>
        </section>

        <section aria-labelledby="acct-h" className={row}>
          <div className="min-w-0 flex-[1_1_260px]">
            <h2 id="acct-h" className="text-body font-medium">Account</h2>
            <p className="text-caption text-ink-2">
              {status === "ready" ? (isGuest ? "You are using a guest session. Your work stays on this device." : "Signed in.") : status === "unconfigured" ? "Firebase is not configured for this build, so everything stays on this device." : status === "loading" ? "Starting your session…" : "Could not start a session. Check your connection."}
            </p>
          </div>
          {status === "ready" && isGuest && (
            <Link to="/sign-in" className={action}>
              Sign in to keep it
            </Link>
          )}
        </section>

        <section aria-labelledby="about-h" className={row}>
          <h2 id="about-h" className="min-w-0 flex-[1_1_260px] text-body font-medium">About</h2>
          <Link to="/welcome" className={action}>
            Welcome page
          </Link>
        </section>
      </div>
    </div>
  );
}
