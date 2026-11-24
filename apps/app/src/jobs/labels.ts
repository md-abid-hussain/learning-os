import type { Job, JobKind } from "@learning-os/schema";

const KIND: Record<JobKind, string> = {
  "course.outline": "Reading the syllabus",
  "course.roadmap": "Drawing the roadmap",
  "unit.build": "Building a unit",
  "source.ingest": "Reading a source",
  "source.digest": "Summarising a source",
  "web.search": "Searching the web",
  "web.fetch": "Reading a web page",
  "index.build": "Indexing your sources",
  "audio.overview": "Making an audio overview",
  suggest: "Writing suggestions",
  "tutor.summarize": "Summarising a chat",
};

/** What a job is called on screen: the caller's own title (`params.title`) or the plain name of its kind, then its progress label. */
export function jobTitle(job: Pick<Job, "kind" | "params" | "progress">): string {
  const own = typeof job.params.title === "string" && job.params.title.trim() ? job.params.title.trim() : KIND[job.kind];
  return job.progress.label ? `${own} · ${job.progress.label}` : own;
}

export const jobRoute = (job: Pick<Job, "where">): "device" | "cloud" | "auto" => job.where;

/** 0 to 1 for a progress bar; an unknown total shows as 0. */
export function jobFraction(job: Pick<Job, "progress" | "state">): number {
  if (job.state === "done") return 1;
  return job.progress.total > 0 ? Math.min(1, job.progress.done / job.progress.total) : 0;
}

/** The plain reason a job is not moving, in the words the tray shows. */
export function jobStatusLine(job: Pick<Job, "state" | "error" | "attempts">): string {
  switch (job.state) {
    case "queued":
      return job.error ? `Waiting to try again: ${job.error}` : "Waiting";
    case "running":
      return "Running";
    case "paused":
      return "Paused";
    case "done":
      return "Done";
    case "failed":
      return job.error ? `Stopped: ${job.error}` : "Stopped";
    case "cancelled":
      return "Cancelled";
  }
}
