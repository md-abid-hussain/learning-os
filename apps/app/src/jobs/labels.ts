import type { Job, JobKind } from "@learning-os/schema";

const KIND: Record<JobKind, string> = {
  "course.outline": "Reading the syllabus",
  "course.roadmap": "Drawing the roadmap",
  "unit.build": "Building a unit",
  "source.ingest": "Reading a source",
  "source.read": "Reading a file",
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

/**
 * An error as a learner can read it: known service failures in plain words, web addresses and codes removed, and never more
 * than a couple of lines (the tray must not fill with a stack of text).
 */
export function friendlyError(message: string): string {
  if (/appcheck|app check/i.test(message)) return "The AI service did not accept this request (App Check). Try again, or check Device and cloud.";
  if (/too many states|schema/i.test(message) && /400/.test(message)) return "The AI service could not use the shape of this request. This is a bug in the app.";
  if (/stayed busy|asked to slow down|high demand|overloaded|unavailable|\b(500|502|503|504)\b/i.test(message)) return "The cloud is busy right now. Nothing was lost: try again in a minute.";
  if (/\b429\b|quota|rate/i.test(message)) return "The cloud asked to slow down or today's allowance is used up. Try again later.";
  if (/\b(401|403)\b|permission/i.test(message)) return "The AI service refused this request. Check Device and cloud.";
  if (/recitation/i.test(message)) return "The AI would not copy that page word for word. Try a shorter page, or paste the text.";
  if (/network|fetch failed|offline|failed to fetch/i.test(message)) return "No connection. It carries on when you are back online.";
  if (/error fetching from|api key|api_key_invalid/i.test(message)) return "The cloud isn't reachable right now. Nothing was lost: try again later.";
  const plain = message.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").replace(/\(AI\/[a-z-]+\)/gi, "").trim();
  return plain.length > 140 ? `${plain.slice(0, 137)}...` : plain || "It did not finish.";
}

/** True when a failure means the cloud did not do it (refused, busy, over its allowance, out of reach), as opposed to a problem with the input. */
export function isCloudRefusal(message: string | undefined): boolean {
  // A request the service could not read is a bug in the app, not a cloud that is out of reach.
  if (message && /too many states|schema/i.test(message) && /400/.test(message)) return false;
  return !!message && /error fetching from|api key|api_key_invalid|appcheck|app check|stayed busy|asked to slow down|high demand|overloaded|unavailable|\b(401|403|429|500|502|503|504)\b|quota|rate limit|permission|network|fetch failed|failed to fetch|offline|api-not-enabled/i.test(message);
}

/** The plain reason a job is not moving, in the words the tray shows. */
export function jobStatusLine(job: Pick<Job, "state" | "error" | "attempts">): string {
  switch (job.state) {
    case "queued":
      return job.error ? `Waiting to try again: ${friendlyError(job.error)}` : "Waiting";
    case "running":
      return "Running";
    case "paused":
      return "Paused";
    case "done":
      return "Done";
    case "failed":
      return job.error ? `Stopped: ${friendlyError(job.error)}` : "Stopped";
    case "cancelled":
      return "Cancelled";
  }
}
