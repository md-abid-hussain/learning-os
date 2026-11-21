import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Info } from "lucide-react";
import { usePolicy } from "@/workspace/policyStore";

/** What stops working under a device-only workspace, for people who build packs and for learners. */
export const DEVICE_ONLY_STOPS = "PDF and photo pack builds and the full worked solutions in Snap & Solve";

/**
 * Tells a person, where it changes what they can do, that their workspace's policy is in force: device-only (AI stays on this
 * device) or a daily cloud limit. Shows nothing when no policy applies. `where` picks the wording for the screen.
 */
export function PolicyNotice({ where }: { where: "learn" | "build" }) {
  const policy = usePolicy();
  if (policy.workspaceId === null || policy.status !== "ready") return null;

  if (policy.policy.deviceOnly) {
    return (
      <Alert variant="info" role="status" data-testid="policy-notice">
        <Info aria-hidden />
        <AlertTitle className="line-clamp-none font-semibold">This workspace keeps AI on this device</AlertTitle>
        <AlertDescription className="text-foreground">
          {where === "build"
            ? `Packs here are built on this device from pasted notes. ${DEVICE_ONLY_STOPS} are switched off by your workspace's settings.`
            : "Hints, quizzes and marking run on this device. The full worked solutions in Snap & Solve are switched off by your workspace's settings."}
        </AlertDescription>
      </Alert>
    );
  }
  if (policy.runsLeft !== null) {
    return (
      <Alert variant="info" role="status" data-testid="policy-notice">
        <Info aria-hidden />
        <AlertTitle className="line-clamp-none font-semibold">{policy.limitReached ? "You've used today's cloud allowance" : "Your workspace limits cloud use"}</AlertTitle>
        <AlertDescription className="text-foreground">
          {policy.limitReached
            ? "On-device help still works. The cloud is available again tomorrow."
            : `You have ${policy.runsLeft} cloud ${policy.runsLeft === 1 ? "run" : "runs"} left today (limit ${policy.policy.cloudCallsPerLearnerPerDay} a day, counted on this device). On-device help is not limited.`}
        </AlertDescription>
      </Alert>
    );
  }
  return null;
}
