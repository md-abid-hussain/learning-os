import type { JobStore } from "@learning-os/jobs";
import type { Job } from "@learning-os/schema";
import { db, type LearningOsDB } from "@/data/db";

/** Jobs in IndexedDB (Dexie): every tab reads the same rows, and a restarted tab resumes from them. */
export function dexieJobStore(database: LearningOsDB = db): JobStore {
  return {
    get: (id) => database.jobs.get(id),
    put: async (job: Job) => {
      await database.jobs.put(job);
    },
    delete: (id) => database.jobs.delete(id),
    list: () => database.jobs.toArray(),
  };
}
