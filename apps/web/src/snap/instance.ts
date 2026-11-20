import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { cancelQueued, getKernel, onQueuedJobDone } from "@/ai/runtime";
import { createSnapSession, type Snap } from "./session";

/** The app's one Snap & Solve session store. */
export const snapSession = createSnapSession({
  kernel: getKernel,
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
