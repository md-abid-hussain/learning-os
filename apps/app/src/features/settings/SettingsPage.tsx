import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { useAuth } from "@/auth/AuthProvider";
import { Segmented } from "@/components/ui/segmented";
import { MOTION_SETTINGS, useMotion, type MotionSetting } from "@/lib/motion";
import { useTheme, type Theme } from "@/lib/theme";
import { useTitle } from "@/lib/useTitle";

const motionHelp: Record<MotionSetting, string> = {
  full: "Short fades, the drawer sliding in, and streamed text.",
  reduced: "Short fades only. No sliding.",
  off: "Everything appears at once.",
};
const motionLabel: Record<MotionSetting, string> = { full: "Full", reduced: "Reduced", off: "Off" };

const action = "ml-auto inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-[8px] border border-line bg-surface px-3 text-small font-medium hover:bg-surface-2";

/** One row of the Settings panel: a name and a short helper on the left, the control on the right (wraps below when narrow). */
function Row({ id, name, help, children }: { id: string; name: string; help?: ReactNode; children?: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-0.5">
        <h2 id={id} className="text-body font-medium">
          {name}
        </h2>
        {help && <div className="text-caption text-ink-2">{help}</div>}
      </div>
      {children}
    </section>
  );
}

/** Settings: one panel of rows (mockup Settings). Packages add their own rows. */
export function Component() {
  useTitle("Settings");
  const { setting, setSetting, level } = useMotion();
  const { theme, setTheme } = useTheme();
  const { status, isGuest } = useAuth();
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5">
      <h1 className="text-h1">Settings</h1>
      <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
        <Row
          id="motion-h"
          name="Motion"
          help={
            <>
              <p>{motionHelp[setting]}</p>
              {level !== setting && <p>Your system asks for reduced motion, so Learning OS is using {motionLabel[level].toLowerCase()} motion.</p>}
            </>
          }
        >
          <Segmented<MotionSetting> label="Motion" value={setting} onChange={setSetting} options={MOTION_SETTINGS.map((s) => ({ value: s, label: motionLabel[s] }))} className="ml-auto" />
        </Row>
        <Row id="theme-h" name="Theme" help="Saved in this browser.">
          <Segmented<Theme>
            label="Theme"
            value={theme}
            onChange={setTheme}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
            className="ml-auto"
          />
        </Row>
        <Row id="dc-h" name="Device and cloud" help="Where your AI ran, side-by-side runs, a benchmark, and offline readiness.">
          <Link to="/settings/device" aria-label="Open device and cloud" className={action}>
            Open
            <ChevronRight aria-hidden="true" className="size-4 text-ink-2" />
          </Link>
        </Row>
        <Row
          id="acct-h"
          name="Account"
          help={status === "ready" ? (isGuest ? "Guest session. Your work stays on this device." : "Signed in.") : status === "unconfigured" ? "Firebase is not configured for this build, so everything stays on this device." : status === "loading" ? "Starting your session…" : "Could not start a session. Check your connection."}
        >
          {status === "ready" && isGuest && (
            <Link to="/sign-in" className={action}>
              Sign in to keep it
            </Link>
          )}
        </Row>
        <Row id="about-h" name="About" help="The page new visitors see first.">
          <Link to="/welcome" className={action}>
            Welcome page
          </Link>
        </Row>
      </div>
    </div>
  );
}
