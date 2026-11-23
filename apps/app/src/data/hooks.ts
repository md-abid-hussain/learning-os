import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo } from "react";
import { db, type CourseRow } from "./db";
import { deriveHome, type HomeModel } from "./home";
import { seedIfEmpty } from "./seed";

/** Seeds the sample content on first run. Mounted once by the shell. */
export function useSeed(): void {
  useEffect(() => {
    void seedIfEmpty();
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
  return useMemo(() => (courses && jobs ? deriveHome(courses, jobs, Date.now()) : undefined), [courses, jobs]);
}
