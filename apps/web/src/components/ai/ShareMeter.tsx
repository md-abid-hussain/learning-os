import type { RouteReason } from "@learning-os/kernel";
import { REASON_SHORT } from "@/components/ai/labels";
import { useMeter, type CloudReason, type MeterSummary } from "@/ai/shareMeter";

/** The cloud reasons in the words a learner reads. Anything not listed falls back to the Kernel's short phrase. */
const CLOUD_REASON_LABEL: Partial<Record<CloudReason, string>> = {
  "too-large-for-device": "too long for this device",
  "needs-cloud-capability": "needs the cloud (a PDF, web search or long output)",
  "no-local-model": "no local model on this device",
  "needs-pdf": "needed a PDF",
  "needs-search": "needed a web search",
  "needs-tools": "needed a tool",
  "needs-long-output": "needed a long answer",
  "needs-audio-video": "needed audio or video",
  "escalated-invalid-output": "checked by the cloud because the device's answer was unusable",
  "escalated-low-confidence": "checked by the cloud because the device was unsure",
  "escalated-no-first-word": "the cloud answered because the device was too slow to start",
  "local-model-not-ready": "local model not ready yet",
  "fell-back": "the device couldn't finish, so the cloud did",
  offline: "offline",
};

export function cloudReasonLabel(reason: CloudReason): string {
  return CLOUD_REASON_LABEL[reason] ?? (reason in REASON_SHORT ? REASON_SHORT[reason as RouteReason] : "switched to the cloud");
}

/** "34 of 41 answers ran on this device this week". Null when nothing has run yet. */
export function shareSentence(summary: Pick<MeterSummary, "total" | "device">): string | null {
  if (summary.total === 0) return null;
  const noun = summary.total === 1 ? "answer" : "answers";
  return `${summary.device} of ${summary.total} ${noun} ran on this device in the last 7 days`;
}

/**
 * Where this device's AI answers ran, from the Kernel's own record of each run. `compact` is the one-line version
 * inside the model status card; the full one lists the cloud runs by reason.
 */
export function ShareMeter({ compact = false }: { compact?: boolean }) {
  const summary = useMeter();
  const sentence = shareSentence(summary);
  if (!sentence) {
    return compact ? null : (
      <p className="text-body text-muted-foreground">
        Nothing has run yet. As you study, this counts how many AI answers ran on this device and how many used the cloud.
      </p>
    );
  }
  const percent = Math.round((summary.device / summary.total) * 100);
  const bar = (
    <div
      role="img"
      aria-label={`${percent}% of answers ran on this device`}
      className="flex h-2 overflow-hidden rounded-full bg-run-cloud-bg"
    >
      <div className="bg-run-device" style={{ width: `${percent}%` }} />
    </div>
  );
  if (compact) {
    return (
      <div className="space-y-2">
        {bar}
        <p className="text-caption text-muted-foreground">{sentence}.</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-body">{sentence}.</p>
        {bar}
      </div>
      {summary.cloud > 0 && (
        <div className="space-y-1">
          <h3 className="text-caption font-medium">The {summary.cloud} that used the cloud</h3>
          <ul className="space-y-0.5 text-body text-muted-foreground">
            {summary.cloudReasons.map(({ reason, count }) => (
              <li key={reason} className="tabular-nums">
                {count} · {cloudReasonLabel(reason)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-1">
        <h3 className="text-caption font-medium">By kind of task</h3>
        <ul className="space-y-0.5 text-body text-muted-foreground">
          {summary.kinds.map(({ kind, device, cloud }) => (
            <li key={kind} className="tabular-nums">
              {kind}: {device} on this device, {cloud} in the cloud
            </li>
          ))}
        </ul>
      </div>
      <p className="text-caption text-muted-foreground">Counts only, kept on this device and cleared when you sign out.</p>
    </div>
  );
}
