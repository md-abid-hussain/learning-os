import { systemClock } from "@learning-os/learner-model";
import { useMemo } from "react";
import { useAuth } from "@/auth/AuthProvider";
import type { StudyDeps } from "./learner";
import { deviceId, learnerStorage } from "./store";

/** Without sign-in (no Firebase configured) the learner is "local": study still works and stays on this device. */
export function useUid(): string {
  return useAuth().user?.uid ?? "local";
}

export function useStudyDeps(): StudyDeps {
  const uid = useUid();
  return useMemo(() => {
    const { events, snapshots } = learnerStorage(uid);
    return { events, snapshots, clock: systemClock, deviceId };
  }, [uid]);
}
