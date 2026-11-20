import { useEffect, type ReactNode } from "react";
import { Clock, Cloud, Square } from "lucide-react";
import type { KernelRunState } from "@/ai/useKernelRun";
import { Markdown } from "@/components/Markdown";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { REASON_SHORT } from "./labels";
import { RunBadge } from "./RunBadge";

/** What a refused task says, with the one thing to do about it. */
const REJECT_COPY: Record<string, string> = {
  NEEDS_LOCAL_MODEL: "This needs the on-device model, which isn't ready on this device yet.",
  TOO_LARGE_FOR_DEVICE: "This is too long for the on-device model and isn't allowed to leave the device.",
  CLOUD_LIMIT_REACHED: "Your workspace has used this month's cloud allowance. On-device tutoring still works.",
  OFFLINE: "You're offline and this can't wait in the queue.",
  NEEDS_CLOUD_BUT_DEVICE_ONLY: "This needs the cloud, but your workspace keeps this content on the device.",
};

export interface StreamTextProps {
  state: KernelRunState;
  onStop(): void;
  onRetry(): void;
  /** Shown once the result is done: Simpler, Another example, Copy, Save. They fade in. */
  actions?: ReactNode;
  /** A line above the answer, for example "Analogy · the selected words". */
  header?: ReactNode;
  /** The language of the answer, when it is not the page's. */
  lang?: string;
  /** "Use the cloud" on a failed answer: runs the same task in the cloud. Leave out when the cloud may not be used. */
  onUseCloud?: () => void;
  /** "Cancel" on a queued answer: removes it from the waiting tasks. */
  onCancel?: () => void;
  className?: string;
}

/**
 * A model answer arriving token by token: preparing, streaming (Stop, or Escape), done (with its RunBadge),
 * interrupted, failed, or queued. The container is one polite live region, busy while streaming, so a screen
 * reader hears the finished answer once and not every token.
 */
export function StreamText({ state, onStop, onRetry, actions, header, lang, onUseCloud, onCancel, className }: StreamTextProps) {
  const { status } = state;
  const active = status === "preparing" || status === "streaming";

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onStop();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [active, onStop]);

  if (status === "idle") return null;

  return (
    <div aria-live="polite" aria-busy={active} className={cn("min-h-24 rounded-lg border bg-card p-4", className)}>
      {header && <div className="mb-2 text-caption text-muted-foreground">{header}</div>}

      {status === "preparing" && (
        <p className="flex items-center gap-2 text-body text-muted-foreground">
          <PulsingDots />
          {state.plannedTarget === "device" ? "Thinking on this device…" : "Asking the cloud…"}
          <Stop onStop={onStop} />
        </p>
      )}

      {(status === "streaming" || status === "done" || status === "interrupted") && (
        <div className={cn("text-body-l", status === "interrupted" && "text-muted-foreground")}>
          <Markdown lang={lang}>{state.text}</Markdown>
          {status === "streaming" && <span aria-hidden className="ml-0.5 inline-block h-4 w-0.5 translate-y-0.5 animate-pulse bg-foreground motion-reduce:animate-none" />}
        </div>
      )}

      {status === "streaming" && (
        <div className="mt-3 flex items-center gap-3">
          <span className="text-caption text-muted-foreground">{state.plannedTarget === "device" ? "Writing on this device…" : "Writing in the cloud…"}</span>
          <Stop onStop={onStop} />
        </div>
      )}

      {status === "done" && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <RunBadge
            target={state.trace?.target ?? "cloud"}
            fellBack={state.trace?.fellBack}
            reason={state.trace ? REASON_SHORT[state.trace.reason] : undefined}
            trace={state.trace}
          />
          {actions && <div className="flex flex-wrap gap-2 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150">{actions}</div>}
        </div>
      )}

      {status === "interrupted" && (
        <div className="mt-3 flex items-center gap-3">
          <span className="text-body text-muted-foreground">Stopped</span>
          <Button size="sm" variant="secondary" onClick={onRetry} className="pointer-coarse:h-11">
            Retry
          </Button>
        </div>
      )}

      {status === "failed" && (
        <div className="space-y-3">
          <p role="alert" className="text-body text-destructive">
            {state.rejected ? (REJECT_COPY[state.rejected] ?? "That can't run right now.") : "That didn't work."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={onRetry} className="pointer-coarse:h-11">
              Try again
            </Button>
            {onUseCloud && (
              <Button size="sm" variant="secondary" onClick={onUseCloud} className="pointer-coarse:h-11">
                <Cloud aria-hidden />
                Use the cloud
              </Button>
            )}
          </div>
        </div>
      )}

      {status === "queued" && (
        <div className="flex flex-wrap items-center gap-3">
          <Clock aria-hidden className="size-4 text-run-queued" />
          <p className="text-body">You're offline. This will run when you're back online.</p>
          <RunBadge target="queued" reason="offline" />
          {onCancel && (
            <Button size="sm" variant="ghost" onClick={onCancel} className="pointer-coarse:h-11">
              Cancel
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function Stop({ onStop }: { onStop(): void }) {
  return (
    <Button size="sm" variant="outline" onClick={onStop} className="ml-auto pointer-coarse:h-11">
      <Square aria-hidden className="size-3.5" />
      Stop
    </Button>
  );
}

function PulsingDots() {
  return (
    <span aria-hidden className="inline-flex gap-1">
      {[0, 1, 2].map((dot) => (
        <span key={dot} className="size-1.5 rounded-full bg-muted-foreground motion-safe:animate-pulse" style={{ animationDelay: `${dot * 150}ms` }} />
      ))}
    </span>
  );
}
