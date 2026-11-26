import { Camera, FlaskConical, LogIn, LogOut, Moon, NotebookPen, Settings, Sun, UserRound } from "lucide-react";
import { AlertDialog, DropdownMenu } from "radix-ui";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Link } from "react-router";
import { useAuth } from "@/auth/AuthProvider";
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
  const [confirming, setConfirming] = useState(false);
  const [creating, setCreating] = useState(false);
  const { setting, setSetting, level } = useMotion();
  const { theme, setTheme } = useTheme();
  const who = status === "ready" ? (isGuest ? "Guest" : (user?.displayName ?? user?.email ?? "Signed in")) : status === "unconfigured" ? "Local only" : status === "error" ? "Sign-in failed" : "Signing in…";

  return (
    <>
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
            <DropdownMenu.Item className={itemClass} onSelect={() => (isGuest ? setConfirming(true) : void signOutUser())}>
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
      <AlertDialog.Root open={confirming} onOpenChange={setConfirming}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-40 bg-ink/30 backdrop-blur-[2px]" />
          <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(440px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 rounded-sheet border border-line bg-surface p-6 shadow-float">
            <AlertDialog.Title className="font-serif text-h3">Sign out as a guest?</AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-body text-ink-2">
              A guest has no account to come back to. Signing out deletes the courses, sources and progress on this device. Make an account first to keep them.
            </AlertDialog.Description>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button asChild onClick={() => setConfirming(false)}>
                <Link to="/sign-in">Keep my work</Link>
              </Button>
              <AlertDialog.Action asChild>
                <Button variant="outline" onClick={() => void signOutUser()}>
                  Delete and sign out
                </Button>
              </AlertDialog.Action>
              <AlertDialog.Cancel asChild>
                <Button variant="ghost">Cancel</Button>
              </AlertDialog.Cancel>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </>
  );
}
