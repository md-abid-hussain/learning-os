import { Search } from "lucide-react";
import { ModelChip } from "@/components/ai/ModelStatus";
import { QueueIndicator } from "@/components/ai/QueueIndicator";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { modKeyLabel, useViewport } from "@/lib/platform";
import { useOverlay } from "@/lib/useOverlay";
import type { User } from "firebase/auth";
import type { WorkspaceSummary } from "@/workspace/bootstrap";
import { AccountMenu } from "./AccountMenu";
import { PhoneStatusChip, SyncChip } from "./StatusChips";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";

interface Props {
  workspace: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
  user: User;
  onCreateAccount(): void;
  onSignOut(): void;
}

/**
 * The StatusBar: workspace switcher, the command trigger, and chips for sync, waiting tasks and the
 * on-device model, then the account. Phones get a slimmer bar: name, a status chip only when something
 * is not normal, search, account.
 */
export function StatusBar({ workspace, workspaces, user, onCreateAccount, onSignOut }: Props) {
  const viewport = useViewport();
  const palette = useOverlay("palette");
  const queue = useOverlay("queue");
  const phone = viewport === "phone";

  return (
    <header className="col-span-full flex min-h-14 items-center gap-2 border-b bg-card pt-[env(safe-area-inset-top)] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))]">
      <WorkspaceSwitcher current={workspace} workspaces={workspaces} />

      {!phone && (
        <Button
          variant="outline"
          onClick={() => palette.setOpen(true)}
          aria-label={`Go to, or do something. Shortcut ${modKeyLabel} K`}
          className="h-10 min-w-0 flex-1 justify-start gap-2 bg-background px-3 font-normal text-muted-foreground shadow-none min-[1025px]:max-w-md max-[1024px]:flex-[0_1_220px] pointer-coarse:h-11"
        >
          <Search aria-hidden className="size-4 shrink-0" />
          <span className="truncate">Go to, or do something…</span>
          <Kbd className="ml-auto shrink-0">
            {modKeyLabel} K
          </Kbd>
        </Button>
      )}

      <div className="ml-auto flex items-center gap-2">
        {phone ? (
          <PhoneStatusChip open={queue.open} onOpenChange={queue.setOpen} />
        ) : (
          <>
            <SyncChip onSeeQueue={() => queue.setOpen(true)} />
            <QueueIndicator open={queue.open} onOpenChange={queue.setOpen} />
            <ModelChip to="/settings/device" />
          </>
        )}
        {phone && (
          <Button variant="ghost" size="icon" aria-label="Go to, or do something" onClick={() => palette.setOpen(true)} className="size-11">
            <Search aria-hidden className="size-5" />
          </Button>
        )}
        <AccountMenu user={user} onCreateAccount={onCreateAccount} onSignOut={onSignOut} />
      </div>
    </header>
  );
}
