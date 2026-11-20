import { useMemo } from "react";
import { systemClock } from "@learning-os/learner-model";
import { useAuth } from "@/auth/AuthProvider";
import { deviceId, learnerStorage } from "@/sync/learnerSync";
import type { StudyDeps } from "./learner";

/**
 * The signed-in person's own study log: the same per-person IndexedDB database that sync uploads from, so an event a
 * study screen records is sent to the account the next time sync runs, and never mixes with another person's on this browser.
 */
export function useStudyDeps(): StudyDeps {
  const { user } = useAuth();
  const uid = user?.uid ?? "signed-out";
  return useMemo(() => {
    const { events, snapshots } = learnerStorage(uid);
    return { events, snapshots, clock: systemClock, deviceId };
  }, [uid]);
}
