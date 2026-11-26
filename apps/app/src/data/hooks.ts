import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { db, type CourseRow } from "./db";
import { deriveHome, type HomeModel } from "./home";
import { seedIfEmpty } from "./seed";

/** Whether first-run seeding has finished in this page load. Until it has, an empty course list may only mean "not seeded yet". */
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

/** Seeds the sample content on first run. Mounted once by the shell. */
export function useSeed(): void {
  useEffect(() => {
    void seedIfEmpty().then(markSeeded, markSeeded);
  }, []);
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
  // An empty list before seeding finishes is not "no courses": keep loading, so a first visit never shows an empty Home.
  const ready = Boolean(courses && jobs) && (seeded || (courses?.length ?? 0) > 0);
  return useMemo(() => (ready && courses && jobs ? deriveHome(courses, jobs, Date.now()) : undefined), [ready, courses, jobs]);
}
