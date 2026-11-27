import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { learnerStorage, packKeyFor } from "@/features/study/lib/store";
import { db, personalDb, type CourseRow } from "./db";
import { deriveHome, type HomeModel } from "./home";
import { retireUnusedSamples, type UsedSample } from "./seed";

/** Whether the start-up sample clean-up has finished in this page load. Until it has, the course list may still hold a sample about to go. */
let seedDone = false;
const seedListeners = new Set<() => void>();
const markSeeded = () => {
  seedDone = true;
  for (const l of seedListeners) l();
};
function useSeedDone(): boolean {
  return useSyncExternalStore(
    (l) => {
      seedListeners.add(l);
      return () => void seedListeners.delete(l);
    },
    () => seedDone,
  );
}

/** A sample counts as used when the learner studied it, wrote a note on it, or chatted about it. */
export const sampleUsedBy =
  (uid: string): UsedSample =>
  async ({ id, packIds }) => {
    // Events are filed under `p_<uid>~<packId>`; older ones may still carry the bare id.
    const keys = [...packIds, ...packIds.map((packId) => packKeyFor(uid, packId))];
    if (packIds.length && (await learnerStorage(uid).db.table("events").where("packId").anyOf(keys).count()) > 0) return true;
    if (packIds.length && (await personalDb.notes.where("packId").anyOf(packIds).count()) > 0) return true;
    return (await db.threads.where("courseId").equals(id).count()) > 0;
  };

/**
 * Start-up, mounted once by the shell: nothing is seeded (samples are added from Home on request), and samples an earlier
 * build seeded are removed unless they were used. Waits for sign-in to settle, so the right person's study history is asked.
 */
export function useSeed(): void {
  const { user, status } = useAuth();
  const uid = user?.uid ?? "local";
  // Only once the person is known: after a failed sign-in their study history cannot be asked, so nothing is removed this time.
  const settled = status === "ready" || status === "unconfigured";
  useEffect(() => {
    if (status === "error") return markSeeded();
    if (!settled || seedDone) return;
    void retireUnusedSamples(db, sampleUsedBy(uid)).then(markSeeded, markSeeded);
  }, [settled, uid, status]);
}

/** Live list of courses, newest activity first. `undefined` while the first read is pending. */
export function useCourses(): CourseRow[] | undefined {
  return useLiveQuery(() => db.courses.orderBy("updatedAt").reverse().toArray(), []);
}

/** What Home shows, recomputed whenever courses or jobs change. `undefined` while loading. */
export function useHomeModel(): HomeModel | undefined {
  const courses = useCourses();
  const jobs = useLiveQuery(() => db.jobs.toArray(), []);
  const seeded = useSeedDone();
  // Until the clean-up has run, the list may still hold samples about to be removed: keep loading rather than flash them.
  const ready = Boolean(courses && jobs) && seeded;
  return useMemo(() => (ready && courses && jobs ? deriveHome(courses, jobs, Date.now()) : undefined), [ready, courses, jobs]);
}
