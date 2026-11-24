import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { cancelQueued, onQueuedJobDone, trackedKernel } from "@/kernel/runtime";
import { createSnapSession, type Snap } from "./session";

/** The app's one Snap & Solve session store. Its calls go through the tracked Kernel, so the route control shows them. */
export const snapSession = createSnapSession({
  kernel: trackedKernel,
  cancelQueued,
  onJobDone: onQueuedJobDone,
  newId: () => crypto.randomUUID(),
  notify: (message, detail) => toast(message, detail ? { description: detail } : undefined),
});

export function useSnap(id: string | undefined): Snap | undefined {
  return useSyncExternalStore(
    snapSession.subscribe,
    () => (id ? snapSession.get(id) : undefined),
    () => undefined,
  );
}
