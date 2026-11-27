import { useRuntime } from "@/kernel/runtime";
import { cn } from "@/lib/utils";

/**
 * Said before the learner starts something that needs the cloud, while they are offline: plainly, what needs a connection and
 * what will happen. `then` is the truthful rest of the sentence ("it runs when you are back online" only where the work
 * really waits in the queue). Nothing is shown online.
 */
export function OfflineNotice({ doing, then, className }: { doing: string; then: string; className?: string }) {
  const { online, queue } = useRuntime();
  if (online && !(queue ?? []).some((item) => !item.kept)) return null;
  if (online) return <p role="status" className={cn("rounded-control bg-offline-soft px-3 py-2 text-small text-offline", className)}>A waiting task is not kept on this device: it is lost if you close this tab.</p>;
  // One true thing: when a waiting task is not kept on this device, "it is saved" would be false, so only the loss is said.
  const unkept = (queue ?? []).some((item) => !item.kept);
  return (
    <p role="status" className={cn("rounded-control bg-offline-soft px-3 py-2 text-small text-offline", className)}>
      You are offline. {doing} needs a connection. {unkept ? "A waiting task is not kept on this device, so it is lost if you close this tab." : then}
    </p>
  );
}
