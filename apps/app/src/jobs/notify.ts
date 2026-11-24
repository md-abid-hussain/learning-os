import type { Job } from "@learning-os/schema";
import { toast } from "sonner";
import { friendlyError, jobTitle } from "./labels";
import { getJobs } from "./runtime";

/** Plain words for a finished or stopped job a learner is waiting for. Other kinds finish quietly. */
export function notificationFor(job: Job): { kind: "success" | "error"; text: string } | null {
  if (job.kind !== "unit.build") return null;
  const title = typeof job.params.title === "string" ? job.params.title : jobTitle(job);
  if (job.state === "done") return { kind: "success", text: `${title} is ready` };
  if (job.state === "failed") return { kind: "error", text: `${title} did not finish${job.error ? `: ${friendlyError(job.error)}` : ""}` };
  return null;
}

/** Toast when a build finishes or stops, in whichever tab is open. Returns the way to stop listening. */
export function startJobNotifications(): () => void {
  const seen = new Set<string>();
  return getJobs().subscribe(({ job }) => {
    const n = notificationFor(job);
    const key = `${job.id}:${job.state}`;
    if (!n || seen.has(key)) return;
    seen.add(key);
    if (n.kind === "success") toast.success(n.text);
    else toast.error(n.text);
  });
}
