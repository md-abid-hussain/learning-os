import { Camera, FlaskConical, LogIn, LogOut, Moon, NotebookPen, Settings, Sun, UserRound } from "lucide-react";
import { AlertDialog, DropdownMenu } from "radix-ui";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Link, useLocation } from "react-router";
import { AuthError, useAuth } from "@/auth/AuthProvider";
import { AUTH_WORDS } from "@/auth/errors";
import { useRuntime } from "@/kernel/runtime";
import { MOTION_SETTINGS, useMotion, type MotionSetting } from "@/lib/motion";
import { useTheme, type Theme } from "@/lib/theme";
import { CreateWorkspaceDialog, WorkspaceSection } from "@/workspace/WorkspaceMenu";

const motionLabels: Record<MotionSetting, string> = { full: "Full", reduced: "Reduced", off: "Off" };
const itemClass =
  "flex h-10 cursor-default items-center gap-2.5 rounded-control px-3 text-small outline-none data-[highlighted]:bg-surface-2";

/** Account menu: who is signed in, the Motion setting (Full, Reduced, Off), theme and Settings. */
export function AccountMenu() {
  const { status, user, isGuest, error, signOutUser } = useAuth();
  const { sync } = useRuntime();
  // Which sign-out question is open: a guest's (their work is deleted) or an account's (keep this device's copy, or remove it).
  const [confirming, setConfirming] = useState<"guest" | "account" | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { pathname } = useLocation();
  // Going somewhere else (the "Keep my work" link, a back button) closes the question.
  useEffect(() => {
    setConfirming(null);
    setProblem(null);
  }, [pathname]);
  const leave = async (removeData: boolean) => {
    setLeaving(true);
    setProblem(null);
    try {
      await signOutUser({ removeData });
      setConfirming(null);
    } catch (e) {
      setProblem(AUTH_WORDS[e instanceof AuthError ? e.failure : "other"]);
    } finally {
      setLeaving(false);
    }
  };
  const [creating, setCreating] = useState(false);
  const { setting, setSetting, level } = useMotion();
  const { theme, setTheme } = useTheme();
  const who = status === "ready" ? (isGuest ? "Guest" : (user?.displayName ?? user?.email ?? "Signed in")) : status === "unconfigured" ? "Local only" : status === "error" ? "Sign-in failed" : "Signing in…";

  return (
    <>
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        aria-label={`Account menu, ${who}`}
        className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-2 transition-colors hover:text-ink"
      >
        <UserRound aria-hidden="true" className="size-5" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className="touch-44 z-50 w-64 rounded-card border border-line bg-surface p-1.5 shadow-float data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <div className="px-3 pb-2 pt-1.5">
            <div className="text-body font-semibold">{who}</div>
            <div className="text-small text-ink-2">
              {status === "unconfigured" ? "Accounts are not set up; everything stays on this device." : (error ?? (isGuest ? "Your work is on this device only." : `${user?.email ?? "Signed in"} · ${sync === "syncing" ? "Syncing progress…" : sync === "attention" ? "Progress not synced yet" : "Progress synced"}`))}
            </div>
          </div>
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          {status === "ready" && user && !isGuest ? <WorkspaceSection onCreate={() => setCreating(true)} /> : null}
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
          {status !== "unconfigured" && (isGuest || !user) ? (
            <DropdownMenu.Item asChild className={itemClass}>
              <Link to="/sign-in">
                <LogIn aria-hidden="true" className="size-4" />
                {isGuest ? "Keep my work: sign in" : "Sign in"}
              </Link>
            </DropdownMenu.Item>
          ) : null}
          {status === "ready" && user ? (
            <DropdownMenu.Item className={itemClass} onSelect={() => setConfirming(isGuest ? "guest" : "account")}>
              <LogOut aria-hidden="true" className="size-4" />
              Sign out
            </DropdownMenu.Item>
          ) : null}
          <DropdownMenu.Item asChild className={itemClass}>
            <Link to="/notes">
              <NotebookPen aria-hidden="true" className="size-4" />
              Notes
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild className={itemClass}>
            <Link to="/snap">
              <Camera aria-hidden="true" className="size-4" />
              Snap &amp; Solve
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild className={itemClass}>
            <Link to="/lab">
              <FlaskConical aria-hidden="true" className="size-4" />
              Lab
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild className={itemClass}>
            <Link to="/settings">
              <Settings aria-hidden="true" className="size-4" />
              Settings
            </Link>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
      <CreateWorkspaceDialog open={creating} onOpenChange={setCreating} />
      <AlertDialog.Root open={confirming !== null} onOpenChange={(open) => !open && !leaving && setConfirming(null)}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-40 bg-ink/30 backdrop-blur-[2px]" />
          <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(440px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 rounded-sheet border border-line bg-surface p-6 shadow-float">
            {confirming === "guest" ? (
              <>
                <AlertDialog.Title className="font-serif text-h3">Sign out as a guest?</AlertDialog.Title>
                <AlertDialog.Description className="mt-2 text-body text-ink-2">
                  A guest has no account to come back to. Signing out deletes the courses, sources and progress on this device. Make an account first to keep them.
                </AlertDialog.Description>
                <div className="mt-5 flex flex-wrap gap-3">
                  <Button asChild onClick={() => setConfirming(null)}>
                    <Link to="/sign-in">Keep my work</Link>
                  </Button>
                  <Button variant="outline" disabled={leaving} onClick={() => void leave(false)}>
                    Delete and sign out
                  </Button>
                  <AlertDialog.Cancel asChild>
                    <Button variant="ghost">Cancel</Button>
                  </AlertDialog.Cancel>
                </div>
              </>
            ) : (
              <>
                <AlertDialog.Title className="font-serif text-h3">Sign out?</AlertDialog.Title>
                <AlertDialog.Description className="mt-2 text-body text-ink-2">
                  Your Personal work is in your account. A copy stays on this device so it opens fast next time. On a shared or public computer, remove it: it is kept in this browser unencrypted. Close any other Learning OS tabs first.
                </AlertDialog.Description>
                {problem && <p role="alert" className="mt-3 text-small text-danger">{problem}</p>}
                <div className="mt-5 flex flex-wrap gap-3">
                  <Button disabled={leaving} onClick={() => void leave(false)}>
                    Sign out
                  </Button>
                  <Button variant="outline" disabled={leaving} onClick={() => void leave(true)}>
                    {leaving ? "Removing…" : "Remove my data from this device"}
                  </Button>
                  <AlertDialog.Cancel asChild>
                    <Button variant="ghost" disabled={leaving}>Cancel</Button>
                  </AlertDialog.Cancel>
                </div>
              </>
            )}
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </>
  );
}
