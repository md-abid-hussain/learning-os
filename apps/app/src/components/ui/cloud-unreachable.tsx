import { useRuntime } from "@/kernel/runtime";
import { cn } from "@/lib/utils";
import { Button } from "./button";

/**
 * The one state for a cloud-only action the cloud did not do: it is refused, busy, over its allowance or out of reach. Short
 * words, no codes or service text, what still works on this device (`works`, said by the caller because only it knows), and a
 * Retry. Said before starting while offline by `OfflineNotice`; this one is for after an attempt failed.
 */
export function CloudUnreachable({ works, onRetry, busy, className }: { works: string; onRetry?: () => void; busy?: boolean; className?: string }) {
  const { online } = useRuntime();
  return (
    <div role="alert" className={cn("flex flex-col gap-2 rounded-control bg-surface-2 px-3 py-2.5 text-small", className)}>
      <p className="font-medium text-ink">{online ? "The cloud isn't reachable right now." : "You are offline."}</p>
      <p className="text-ink-2">{works}</p>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" className="self-start pointer-coarse:h-11" onClick={onRetry} disabled={busy}>
          Retry
        </Button>
      )}
    </div>
  );
}
