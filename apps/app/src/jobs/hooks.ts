import type { Job } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/data/db";

const ACTIVE = ["queued", "running", "paused"] as const;
const DAY = 24 * 60 * 60 * 1000;

/** Jobs that are not finished, oldest first. `undefined` while loading. */
export function useActiveJobs(): Job[] | undefined {
  return useLiveQuery(async () => (await db.jobs.where("state").anyOf(...ACTIVE).toArray()).sort((a, b) => a.createdAt - b.createdAt), []);
}

/** Jobs that finished or stopped in the last 24 hours, newest first (the tray keeps them that long). */
export function useRecentJobs(): Job[] | undefined {
  return useLiveQuery(async () => {
    const since = Date.now() - DAY;
    return (await db.jobs.where("state").anyOf("done", "failed", "cancelled").toArray()).filter((j) => j.updatedAt >= since).sort((a, b) => b.updatedAt - a.updatedAt);
  }, []);
}
