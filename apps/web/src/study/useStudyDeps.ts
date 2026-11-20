import { useMemo } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { studyDepsFor, type StudyDeps } from "./learner";

/** The signed-in person's own study log. Screens that record or read study events take their dependencies from here. */
export function useStudyDeps(): StudyDeps {
  const { user } = useAuth();
  const uid = user?.uid ?? "signed-out";
  return useMemo(() => studyDepsFor(uid), [uid]);
}
