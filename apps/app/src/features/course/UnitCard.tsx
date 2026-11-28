import type { PackState } from "@learning-os/learner-model";
import type { Pack } from "@learning-os/schema";
import { useState } from "react";
import { Link } from "react-router";
import { SpotlightCard } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { CloudUnreachable } from "@/components/ui/cloud-unreachable";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { isCloudRefusal } from "@/jobs/labels";
import { getJobs } from "@/jobs/runtime";
import { useJobWait, useNow, waitLine } from "@/jobs/waits";
import { conceptRows, packLevel, secureCount } from "@/features/study/lib/overview";
import { packBase } from "@/features/study/lib/paths";
import { MasteryMeter } from "@/features/study/ui/MasteryMeter";
import { UnitStartButton } from "@/features/study/ui/UnitStartButton";
import { discardUnitBuild, startUnitBuild, stopUnitBuild } from "./lib/unitActions";
import type { BuildStep } from "./lib/steps";
import type { UnitEntry } from "./lib/useUnitStates";
import type { UnitView } from "./lib/unitState";

const TONE: Record<UnitView["phase"], "device" | "cloud" | "outline" | "neutral"> = {
  ready: "device",
  building: "cloud",
  waiting: "cloud",
  paused: "neutral",
  stopped: "outline",
  failed: "outline",
  "not-built": "neutral",
};

/** One unit of a course: its state (from `unitState`, the same as the Jobs tray), its steps while it builds, and what you can do now. */
export function UnitCard({ entry, pack, state }: { entry: UnitEntry; pack?: Pack; state?: PackState }) {
  const { view, unit, courseId, courseTitle } = entry;
  const [confirm, setConfirm] = useState(false);
  const wait = useJobWait(view.job?.id ?? "");
  const waiting = view.job?.state === "running" ? wait : undefined;
  const now = useNow(waiting?.until !== undefined);
  const rows = pack && state ? conceptRows(pack, state, Date.now()) : [];
  const building = view.phase === "building" || view.phase === "waiting" || view.phase === "paused";
  const build = () => void startUnitBuild(courseId, courseTitle, unit);
  const refused = view.phase === "failed" && isCloudRefusal(unit.error);

  return (
    <SpotlightCard className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-h3 font-semibold">{unit.title}</h2>
        <Chip tone={TONE[view.phase]}>{view.chip}</Chip>
      </div>
      {unit.weeks && <p className="text-small text-ink-2">{unit.weeks}</p>}

      {view.phase === "ready" && pack && state && (
        <>
          <MasteryMeter level={packLevel(rows)} />
          <p className="text-small text-ink-2">
            {secureCount(rows)} of {rows.length} concepts secure
          </p>
        </>
      )}

      {view.phase !== "ready" && view.phase !== "not-built" && (
        <p className="text-small text-ink-2" role={building ? "status" : undefined}>
          {waiting ? `${waitLine(waiting, now)}${view.total !== undefined ? `, ${view.ready} of ${view.total} ready` : ""}` : view.line}
        </p>
      )}

      {view.steps.length > 0 && (
        <>
          <div role="progressbar" aria-label={`Building ${unit.title}`} aria-valuenow={Math.round(view.fraction * 100)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 rounded-full bg-surface-2">
            <div className={`h-1.5 rounded-full transition-[width] ${building ? "bg-ink" : "bg-ink-2"}`} style={{ width: `${view.fraction * 100}%` }} />
          </div>
          <Steps steps={view.steps} paused={view.phase !== "building"} />
        </>
      )}
      {building && <p className="text-caption text-ink-2">Runs while a Learning OS tab is open. Close it and it carries on from here next time.</p>}

      {view.phase === "failed" && (refused ? <CloudUnreachable works="Your other units, cards and practice still work on this device." onRetry={build} /> : view.error && <p className="text-small text-danger">{view.error}</p>)}

      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        {view.phase === "ready" && pack && (
          <>
            <UnitStartButton pack={pack} />
            <Button variant="outline" asChild>
              <Link to={packBase(pack.id)}>Overview</Link>
            </Button>
            <Button variant="ghost" onClick={build}>
              Rebuild
            </Button>
          </>
        )}
        {view.phase === "not-built" && <Button onClick={build}>Build this unit</Button>}
        {view.openable && (
          <Button variant={view.phase === "stopped" ? "outline" : "default"} asChild>
            <Link to={packBase(entry.packId)} aria-label={`Open the ${view.ready} ready concepts of ${unit.title}`}>
              Open
            </Link>
          </Button>
        )}
        {view.phase === "paused" && view.job && (
          <Button onClick={() => void getJobs().resume(view.job!.id)}>Resume</Button>
        )}
        {building && view.job && (
          <Button variant="outline" onClick={() => void stopUnitBuild(view.job!.id)}>
            Stop
          </Button>
        )}
        {view.phase === "stopped" && <Button onClick={build}>Resume</Button>}
        {view.phase === "failed" && !refused && (
          <Button variant="outline" onClick={build}>
            Try again
          </Button>
        )}
        {(view.phase === "stopped" || view.phase === "failed") && view.resumable && (
          <Button variant="ghost" onClick={() => setConfirm(true)}>
            Discard
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Discard ${view.ready === 1 ? "1 ready concept" : `${view.ready} ready concepts`}?`}
        body="What this build finished is deleted, including anything you can open now, and the unit goes back to not built. Your progress on it stays. Building it again starts from the beginning."
        keep="Keep them"
        confirm="Discard"
        onConfirm={() => void discardUnitBuild(courseId, unit.id)}
      />
    </SpotlightCard>
  );
}

/** The named steps of a build: done, current and still to do (design system 5.4). */
export function Steps({ steps, paused }: { steps: BuildStep[]; paused: boolean }) {
  return (
    <ol aria-label="Build steps" className="flex flex-wrap gap-x-4 gap-y-1 text-caption">
      {steps.map((s) => (
        <li key={s.id} aria-current={s.state === "current" ? "step" : undefined} className={s.state === "current" ? "font-medium text-ink" : s.state === "done" ? "text-ink-2" : "text-ink-2 opacity-60"}>
          <span aria-hidden="true">{s.state === "done" ? "✓ " : s.state === "current" ? "● " : "○ "}</span>
          {s.label}
          {s.detail ? <span className="ml-1.5 text-ink-2">{s.detail}</span> : null}
          <span className="sr-only">{s.state === "done" ? ", done" : s.state === "current" ? (paused ? ", stopped here" : ", in progress") : ", waiting"}</span>
        </li>
      ))}
    </ol>
  );
}
