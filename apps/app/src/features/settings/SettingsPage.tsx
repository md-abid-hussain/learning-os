import { Moon, Sun } from "lucide-react";
import { Link } from "react-router";
import { Reveal } from "@/components/fx";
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
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-control bg-surface-2 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex h-10 items-center gap-2 rounded-[6px] px-4 text-small font-medium text-ink-2 transition-colors",
            value === o.value && "bg-surface text-ink shadow-card",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Settings stub with the two settings the shell owns: Motion and Theme. Packages add their own sections as `<section>` blocks. */
export function Component() {
  useTitle("Settings");
  const { setting, setSetting, level } = useMotion();
  const { theme, setTheme } = useTheme();
  const { status, isGuest } = useAuth();
  return (
    <Reveal className="touch-44 flex max-w-[720px] flex-col gap-10">
      <h1 className="font-serif text-h2">Settings</h1>

      <section aria-labelledby="motion-h" className="flex flex-col gap-3">
        <h2 id="motion-h" className="text-[20px] font-semibold">Motion</h2>
        <Segmented
          label="Motion"
          value={setting}
          onChange={setSetting}
          options={MOTION_SETTINGS.map((s) => ({ value: s, label: motionLabel[s] }))}
        />
        <p className="text-ink-2">{motionHelp[setting]}</p>
        {level !== setting && (
          <p className="text-small text-ink-2">Your system asks for reduced motion, so Learning OS is using {motionLabel[level].toLowerCase()} motion.</p>
        )}
      </section>

      <section aria-labelledby="theme-h" className="flex flex-col gap-3">
        <h2 id="theme-h" className="text-[20px] font-semibold">Theme</h2>
        <Segmented<Theme>
          label="Theme"
          value={theme}
          onChange={setTheme}
          options={[
            { value: "light", label: "Light", icon: <Sun aria-hidden="true" className="size-4" /> },
            { value: "dark", label: "Dark", icon: <Moon aria-hidden="true" className="size-4" /> },
          ]}
        />
      </section>

      <section aria-labelledby="dc-h" className="flex flex-col gap-2">
        <h2 id="dc-h" className="text-[20px] font-semibold">Device and cloud</h2>
        <p className="text-ink-2">Where your AI ran and how fast, the same prompt both ways, a benchmark, and whether this device can tutor offline.</p>
        <Link to="/settings/device" className="inline-flex h-10 w-fit items-center rounded-full border border-line px-4 text-small font-medium hover:bg-surface-2">
          Open device and cloud
        </Link>
      </section>

      <section aria-labelledby="acct-h" className="flex flex-col gap-2">
        <h2 id="acct-h" className="text-[20px] font-semibold">Account</h2>
        <p className="text-ink-2">
          {status === "ready" ? (isGuest ? "You are using a guest session. Your work stays on this device." : "Signed in.") : status === "unconfigured" ? "Firebase is not configured for this build, so everything stays on this device." : status === "loading" ? "Starting your session…" : "Could not start a session. Check your connection."}
        </p>
        {status === "ready" && isGuest && (
          <Link to="/sign-in" className="inline-flex h-10 w-fit items-center rounded-full border border-line px-4 text-small font-medium hover:bg-surface-2">
            Sign in to keep it
          </Link>
        )}
      </section>

      <section aria-labelledby="about-h" className="flex flex-col gap-2">
        <h2 id="about-h" className="text-[20px] font-semibold">About</h2>
        <Link to="/welcome" className="inline-flex w-fit items-center text-ink underline underline-offset-4">See the welcome page again</Link>
      </section>
    </Reveal>
  );
}
