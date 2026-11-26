import { systemClock } from "@learning-os/learner-model";
import { useMemo } from "react";
import { useAuth } from "@/auth/AuthProvider";
import type { StudyDeps } from "./learner";
import { deviceId, learnerStorage } from "./store";

/** Without sign-in (no Firebase configured) the learner is "local": study still works and stays on this device. */
export function useUid(): string {
  return useAuth().user?.uid ?? "local";
}

/**
 * Until sign-in has resolved the person (`status` "loading": a reload before `onAuthStateChanged` fires, or a session that ended
 * and a guest is being started), the uid is only the `local` guess, and the person may turn out to be someone else (another
 * account on a shared device, or a guest). Reads may use it; writes are refused (`settled` false) so no event is filed under it.
 */
export function useStudyDeps(): StudyDeps {
  const uid = useUid();
  const settled = useAuth().status !== "loading";
  return useMemo(() => {
    const { events, snapshots } = learnerStorage(uid);
    return { events, snapshots, clock: systemClock, deviceId, settled };
  }, [uid, settled]);
}
