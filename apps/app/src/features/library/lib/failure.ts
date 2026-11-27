import type { Job } from "@learning-os/schema";

/** A failed job's message as a few plain words for the source row (the full text stays in the Jobs tray). */
export function shortFailure(error: string | undefined): string {
  const text = (error ?? "").toLowerCase();
  if (!text) return "see Jobs";
  if (/no answer/.test(text)) return "no answer";
  if (/no sources/.test(text)) return "no sources";
  if (/could not be read|could not read/.test(text)) return "page not readable";
  if (/web address/.test(text)) return "not a web address";
  if (/recitation/.test(text)) return "page not copyable";
  if (/offline|connection/.test(text)) return "no connection";
  return "see Jobs";
}

/** The newest failed job's reason for each source, by the `sourceId` the job carries. */
export function failuresBySource(jobs: readonly Job[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const job of [...jobs].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const id = job.params.sourceId;
    if (job.state === "failed" && typeof id === "string" && !out.has(id)) out.set(id, shortFailure(job.error));
  }
  return out;
}

/** The newest failed job of each source, so a screen can offer Retry on it. */
export function failedJobBySource(jobs: readonly Job[]): Map<string, Job> {
  const out = new Map<string, Job>();
  for (const job of [...jobs].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const id = job.params.sourceId;
    if (job.state === "failed" && typeof id === "string" && !out.has(id)) out.set(id, job);
  }
  return out;
}
