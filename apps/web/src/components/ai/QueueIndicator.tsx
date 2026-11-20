import { useRef, type ReactNode } from "react";
import { CircleAlert, Clock, RefreshCw } from "lucide-react";
import { cancelQueued, useRuntime, type QueueItem } from "@/ai/runtime";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { useViewport } from "@/lib/platform";
import { cn } from "@/lib/utils";

/** The chip's words, with its tone. Each state has its own icon and words: never colour alone. */
export function queueChip(items: QueueItem[]): { label: string; variant: "queued" | "cloud" | "danger"; icon: ReactNode } {
  const attention = items.filter((item) => item.status === "attention").length;
  if (attention > 0) {
    return {
      label: attention === 1 ? "1 needs attention" : `${attention} need attention`,
      variant: "danger",
      icon: <CircleAlert aria-hidden className="size-4" />,
    };
  }
  if (items.some((item) => item.status === "running")) {
    return { label: `Running 1 of ${items.length}`, variant: "cloud", icon: <Spinner aria-hidden className="size-4 motion-reduce:animate-none" /> };
  }
  return { label: `${items.length} waiting`, variant: "queued", icon: <Clock aria-hidden className="size-4" /> };
}

const heading = (n: number) => `${n} ${n === 1 ? "task" : "tasks"} waiting`;

/**
 * The list of cloud tasks waiting on this device, in the order they will run. Used by the QueueIndicator
 * popover (desktop and tablet) and by the phone sheet. Only cloud tasks are queued here.
 */
export function QueueList({ variant, onEmpty }: { variant: "popover" | "sheet"; onEmpty: () => void }) {
  const { queue, online } = useRuntime();
  const list = useRef<HTMLUListElement>(null);

  async function cancel(item: QueueItem) {
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>("button[data-cancel]") ?? [])];
    const index = buttons.findIndex((button) => button.dataset.cancel === item.id);
    await cancelQueued(item.id);
    // Focus moves to the next row's action, or the previous one if it was the last. An empty list goes to the stage.
    const remaining = buttons.filter((button) => button.dataset.cancel !== item.id);
    const next = remaining[Math.min(index, remaining.length - 1)];
    if (remaining.length === 0) {
      onEmpty();
      document.getElementById("stage")?.focus();
    } else {
      queueMicrotask(() => next?.focus());
    }
  }

  const intro = online
    ? "They run in the cloud when you're back online."
    : variant === "popover"
      ? "You're offline. These run in the cloud when you're back online, in this order."
      : "They run in the cloud when you're back online.";

  return (
    <div className="space-y-3">
      <div>
        {variant === "popover" && <h2 id="queue-popover-title" className="font-display text-title-s font-semibold">{heading(queue.length)}</h2>}
        <p className="text-body text-muted-foreground">{intro}</p>
      </div>
      <ul ref={list} className="divide-y rounded-lg border">
        {queue.map((item, index) => (
          <li key={item.id} className="flex items-start gap-3 p-3">
            <span className={cn("mt-0.5", item.status === "attention" ? "text-destructive" : "text-muted-foreground")}>
              {item.status === "running" ? (
                <RefreshCw aria-hidden className="size-4 motion-safe:animate-spin" />
              ) : item.status === "attention" ? (
                <CircleAlert aria-hidden className="size-4" />
              ) : (
                <Clock aria-hidden className="size-4" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-body font-medium break-words">{item.title}</p>
              <p className="text-caption text-muted-foreground">
                {item.status === "running"
                  ? "Running now"
                  : item.status === "attention"
                    ? "Didn't finish after 5 tries."
                    : item.meta + (index === 0 && !online ? " · runs when you're back online" : "")}
              </p>
            </div>
            {item.status !== "running" && (
              <Button
                variant="ghost"
                size="sm"
                data-cancel={item.id}
                aria-label={`Cancel ${item.title}`}
                onClick={() => void cancel(item)}
                className="pointer-coarse:h-11"
              >
                Cancel
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface QueueIndicatorProps {
  open: boolean;
  onOpenChange(open: boolean): void;
}

/**
 * The status-bar chip for cloud tasks waiting on this device. Renders nothing when the queue is empty.
 * On a phone the status chip carries the count instead, so this renders nothing there.
 */
export function QueueIndicator({ open, onOpenChange }: QueueIndicatorProps) {
  const { queue } = useRuntime();
  const viewport = useViewport();
  if (queue.length === 0 || viewport === "phone") return null;
  const chip = queueChip(queue);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`${chip.label}. Show queue`} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
          <Badge variant={chip.variant} className="h-8 gap-1.5 border px-3 text-caption pointer-coarse:h-11">
            {chip.icon}
            {chip.label}
          </Badge>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-labelledby="queue-popover-title" className="w-[min(380px,calc(100vw-2rem))]">
        <QueueList variant="popover" onEmpty={() => onOpenChange(false)} />
      </PopoverContent>
    </Popover>
  );
}

/** The phone's waiting-tasks sheet. Named by its heading, with a visible Close. */
export function QueueSheet({ open, onOpenChange, children }: QueueIndicatorProps & { children?: ReactNode }) {
  const { queue } = useRuntime();
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader className="text-left">
          <DrawerTitle className="font-display text-title-s">{queue.length > 0 ? heading(queue.length) : "You're offline"}</DrawerTitle>
          <DrawerDescription className="sr-only">Cloud tasks waiting on this device.</DrawerDescription>
        </DrawerHeader>
        <div className="max-h-[70dvh] overflow-y-auto px-4">
          {queue.length > 0 ? <QueueList variant="sheet" onEmpty={() => onOpenChange(false)} /> : children}
        </div>
        <div className="px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <DrawerClose asChild>
            <Button variant="secondary" className="w-full pointer-coarse:h-11">
              Close
            </Button>
          </DrawerClose>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
