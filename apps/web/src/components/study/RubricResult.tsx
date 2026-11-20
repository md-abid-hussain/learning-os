import { forwardRef } from "react";
import { Cloud, CircleCheck, CircleDashed, CircleX, TriangleAlert } from "lucide-react";
import { Markdown } from "@/components/Markdown";
import { RunBadge } from "@/components/ai/RunBadge";
import { REASON_SHORT } from "@/components/ai/labels";
import { Button } from "@/components/ui/button";
import type { GradeUi } from "@/study/useGrader";
import type { CriterionStatus } from "@/study/grading";

const STATUS: Record<CriterionStatus, { word: string; Icon: typeof CircleCheck; tone: string }> = {
  met: { word: "Met", Icon: CircleCheck, tone: "text-success" },
  partly: { word: "Partly met", Icon: CircleDashed, tone: "text-warning" },
  missed: { word: "Missed", Icon: CircleX, tone: "text-destructive" },
};

const marks = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export interface RubricResultProps {
  ui: Extract<GradeUi, { status: "graded" }>;
  /** The cloud may be used for a re-check right now (online, allowance left, not a device-only workspace). */
  cloudAvailable: boolean;
  /** The device is offline: said when the cloud check cannot be offered. */
  offline: boolean;
  onCheckInCloud(): void;
}

/**
 * A graded written answer: the score, the one badge that says where it ran (with the trace behind it), the feedback that
 * names the first thing wrong, and every criterion with its status word and reason, so no score appears without reasons. The
 * whole result is one polite live region, so it is announced once, with the score.
 */
export const RubricResult = forwardRef<HTMLHeadingElement, RubricResultProps>(function RubricResult({ ui, cloudAvailable, offline, onCheckInCloud }, scoreRef) {
  const { grade, trace, cloud } = ui;

  return (
    <section role="status" aria-live="polite" aria-labelledby="score-heading" className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="score-heading" ref={scoreRef} tabIndex={-1} className="flex items-baseline gap-2 outline-none">
          <span className="font-display text-stat font-semibold tabular-nums">{marks(grade.earned)}</span>
          <span className="text-body text-muted-foreground">out of {marks(grade.available)}</span>
        </h3>
        <RunBadge target={trace.target} size="md" fellBack={trace.fellBack} reason={REASON_SHORT[trace.reason]} trace={trace} />
      </div>

      <div className="text-body-l">
        <Markdown>{grade.feedback}</Markdown>
      </div>

      <ul className="divide-y rounded-md border">
        {grade.criteria.map((c) => {
          const { word, Icon, tone } = STATUS[c.status];
          return (
            <li key={c.id} className="flex gap-3 p-3">
              <Icon aria-hidden className={`mt-0.5 size-5 shrink-0 ${tone}`} />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-medium">{c.description}</p>
                <p className="text-body text-muted-foreground">
                  <span className="font-medium text-foreground">{word}.</span> {c.reason}
                </p>
              </div>
              <p className="shrink-0 text-body tabular-nums text-muted-foreground">
                <span className="sr-only">Marks: </span>
                {marks(c.marks)}/{marks(c.available)}
              </p>
            </li>
          );
        })}
      </ul>

      {cloud === "done" && <p className="text-caption text-muted-foreground">Checked in the cloud. This grade replaced the one from this device.</p>}

      {grade.lowConfidence && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-warning/40 bg-warning-soft p-3">
          <TriangleAlert aria-hidden className="size-5 shrink-0 text-warning" />
          <p className="min-w-0 flex-1 text-body">
            We're not sure about this grade.
            {trace.target === "device" && cloud === "checking" && " Asking the cloud…"}
            {trace.target === "device" && cloud !== "checking" && cloudAvailable && " Check it with the cloud."}
            {trace.target === "device" && cloud !== "checking" && !cloudAvailable && offline && " The cloud check needs a connection."}
            {cloud === "unavailable" && " The cloud check couldn't run. Try again when you're back online."}
            {cloud === "failed" && " The cloud check didn't work."}
          </p>
          {trace.target === "device" && cloud !== "checking" && cloudAvailable && (
            <Button size="sm" variant="secondary" onClick={onCheckInCloud} className="pointer-coarse:h-11">
              <Cloud aria-hidden />
              Check with the cloud
            </Button>
          )}
        </div>
      )}
    </section>
  );
});

