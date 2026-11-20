import { useState } from "react";
import { CircleAlert, Clock, Cloud, CloudCheck, CloudOff, RefreshCw } from "lucide-react";
import { checkConnection, useRuntime } from "@/ai/runtime";
import { useAuth } from "@/auth/AuthProvider";
import { QueueSheet, queueChip } from "@/components/ai/QueueIndicator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { isPhoneDevice } from "@/lib/platform";
import { requestSync } from "@/sync/learnerSync";

const chipButton =
  "rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** What the offline popover and the phone status sheet say. */
function OfflineDetails({ waiting, onSeeQueue, onClose, showHeading = true }: { waiting: number; onSeeQueue(): void; onClose(): void; showHeading?: boolean }) {
  const [trying, setTrying] = useState(false);
  async function reconnect() {
    setTrying(true);
    const ok = await checkConnection();
    setTrying(false);
    if (ok) onClose();
  }
  return (
    <div className="space-y-3">
      <div>
        {showHeading && (
          <h2 id="offline-details-title" className="font-display text-title-s font-semibold">
            You're offline
          </h2>
        )}
        <p className="text-body text-muted-foreground">
          {isPhoneDevice
            ? "Reading, cards and multiple-choice practice still work. Your progress is saved on this device and syncs when you're back online."
            : "On-device tutoring still works. Your progress is saved on this device and syncs when you're back online."}
        </p>
      </div>
      <div className="flex flex-col items-start gap-1">
        <Button variant="ghost" size="sm" onClick={() => void reconnect()} disabled={trying} className="-ml-2 pointer-coarse:h-11">
          {trying ? <Spinner aria-hidden /> : <RefreshCw aria-hidden />}
          Try to reconnect
        </Button>
        {waiting > 0 && (
          <Button variant="ghost" size="sm" onClick={onSeeQueue} className="-ml-2 pointer-coarse:h-11">
            <Clock aria-hidden />
            See {waiting} waiting {waiting === 1 ? "task" : "tasks"}
          </Button>
        )}
      </div>
    </div>
  );
}

/** What the "needs attention" popover says. Fixed sentences: the SDK's own text never reaches the screen. */
function AttentionDetails({ workspaceFailed, onRetry }: { workspaceFailed: boolean; onRetry(): void }) {
  return (
    <div className="space-y-3">
      <div>
        <h2 id="attention-details-title" className="font-display text-title-s font-semibold">
          Sync needs attention
        </h2>
        <p className="text-body text-muted-foreground">
          {workspaceFailed
            ? "Your workspace couldn't be opened, so nothing is syncing. Your progress is saved on this device."
            : "Some of your progress hasn't reached your account yet. It's saved on this device and we'll keep trying."}
        </p>
      </div>
      <Button variant="ghost" size="sm" onClick={onRetry} className="-ml-2 pointer-coarse:h-11">
        <RefreshCw aria-hidden />
        Try again
      </Button>
    </div>
  );
}

/**
 * The sync chip: Synced, Syncing…, Offline, or Sync needs attention. Offline is shown calmly on a neutral
 * fill, never red. The offline and attention chips open details.
 */
export function SyncChip({ onSeeQueue }: { onSeeQueue(): void }) {
  const { online, sync, queued } = useRuntime();
  const { workspaceError, retryWorkspace } = useAuth();
  const [open, setOpen] = useState(false);
  // A workspace that failed to open means nothing is syncing, whatever the last sync round said.
  const attention = online && (workspaceError !== null || sync === "attention");

  const state = !online
    ? { label: "Offline", icon: <CloudOff aria-hidden className="size-4" />, variant: "neutral" as const }
    : attention
      ? { label: "Sync needs attention", icon: <CircleAlert aria-hidden className="size-4" />, variant: "warning" as const }
      : sync === "syncing"
      ? { label: "Syncing…", icon: <Spinner aria-hidden className="size-4 motion-reduce:animate-none" />, variant: "neutral" as const }
      : { label: "Synced", icon: <CloudCheck aria-hidden className="size-4" />, variant: "neutral" as const };

  const chip = (
    <Badge variant={state.variant} className="h-8 gap-1.5 border px-3 text-caption pointer-coarse:h-11">
      {state.icon}
      {state.label}
    </Badge>
  );

  if (online && !attention) return <span aria-label={`${state.label}. Sync status`}>{chip}</span>;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`${state.label}. Sync details`} className={chipButton}>
          {chip}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-labelledby={attention ? "attention-details-title" : "offline-details-title"} className="w-[min(380px,calc(100vw-2rem))]">
        {attention ? (
          <AttentionDetails
            workspaceFailed={workspaceError !== null}
            onRetry={() => {
              setOpen(false);
              if (workspaceError !== null) retryWorkspace();
              void requestSync({ force: true });
            }}
          />
        ) : (
          <OfflineDetails
            waiting={queued}
            onClose={() => setOpen(false)}
            onSeeQueue={() => {
              setOpen(false);
              onSeeQueue();
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The phone's status chip: shown only when something is not normal (offline, or tasks waiting). It carries
 * the waiting count and opens the waiting-tasks sheet.
 */
export function PhoneStatusChip({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  const { online, queue, queued, sync } = useRuntime();
  const { workspaceError, retryWorkspace } = useAuth();
  const attention = online && queued === 0 && (workspaceError !== null || sync === "attention");
  if (attention) {
    return (
      <>
        <button type="button" aria-label="Sync needs attention. Details" onClick={() => onOpenChange(true)} className={chipButton}>
          <Badge variant="warning" className="h-11 gap-1.5 border px-3 text-caption">
            <CircleAlert aria-hidden className="size-4" />
            Sync needs attention
          </Badge>
        </button>
        <QueueSheet open={open} onOpenChange={onOpenChange}>
          <AttentionDetails
            workspaceFailed={workspaceError !== null}
            onRetry={() => {
              onOpenChange(false);
              if (workspaceError !== null) retryWorkspace();
              void requestSync({ force: true });
            }}
          />
        </QueueSheet>
      </>
    );
  }
  if (online && queued === 0) return null;
  const chip = queued > 0 ? queueChip(queue) : null;
  const label = chip && !online ? `${queued} waiting` : (chip?.label ?? "Offline");
  const name = !online ? (queued > 0 ? `Offline, ${queued} waiting. Status details` : "Offline. Status details") : `${label}. Show queue`;
  return (
    <>
      <button type="button" aria-label={name} onClick={() => onOpenChange(true)} className={chipButton}>
        <Badge variant={!online && queued === 0 ? "neutral" : (chip?.variant ?? "neutral")} className="h-11 gap-1.5 border px-3 text-caption">
          {!online && queued === 0 ? <CloudOff aria-hidden className="size-4" /> : (chip?.icon ?? <Cloud aria-hidden className="size-4" />)}
          {label}
        </Badge>
      </button>
      <QueueSheet open={open} onOpenChange={onOpenChange}>
        <OfflineDetails showHeading={false} waiting={queued} onSeeQueue={() => {}} onClose={() => onOpenChange(false)} />
      </QueueSheet>
    </>
  );
}
