import type { Pack } from "@learning-os/schema";
import { topicsToBuild } from "@learning-os/schema";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { friendlyError } from "@/jobs/labels";
import { useJobWait, useNow, waitLine } from "@/jobs/waits";
import { packBase } from "@/features/study/lib/paths";
import { useUnitStart } from "@/features/study/lib/useUnitStart";
import { discardUnitBuild, startUnitBuild } from "./lib/unitActions";
import type { UnitEntry } from "./lib/useUnitStates";
import { MasteryBar, StatusPill } from "./ui/StatusPill";

const topicsLine = (n: number, diagrams?: number) => [`${n} ${n === 1 ? "topic" : "topics"}`, diagrams ? `${diagrams} ${diagrams === 1 ? "diagram" : "diagrams"}` : null].filter(Boolean).join(", ");

/** The row's slots (approved mockup): a 132 px status, a 110 px mastery bar and an 84 px action, after the title. */
function Trailing({ status, mastery, action }: { status: React.ReactNode; mastery: React.ReactNode; action: React.ReactNode }) {
  return (
    <span className="ml-auto flex items-center gap-4">
      <span className="flex w-[132px]">{status}</span>
      {mastery}
      <span className="flex w-[84px] justify-end">{action}</span>
    </span>
  );
}

/**
 * One unit as a row (approved design §5, Course): number, title and sub-line, status pill, mastery bar, then one action. On a
 * narrow page the trailing slots wrap to a second line; nothing overlaps.
 */
export function UnitRow({ entry, index, pack, secure }: { entry: UnitEntry; index: number; pack?: Pack; secure?: { secure: number; total: number } }) {
  const { view, unit, courseId, courseTitle } = entry;
  const [confirm, setConfirm] = useState(false);
  const start = useUnitStart(view.phase === "ready" ? pack : undefined);
  const wait = useJobWait(view.job?.id ?? "");
  const waiting = view.job?.state === "running" ? wait : undefined;
  const now = useNow(waiting?.until !== undefined);
  const build = () => void startUnitBuild(courseId, courseTitle, unit);
  const topics = topicsToBuild(unit.topics).length || pack?.concepts.length || 0;
  const of = view.total !== undefined ? `${view.ready} of ${view.total}` : "";
  const sub =
    view.phase === "ready"
      ? topicsLine(topics, pack?.diagrams.length)
      : view.phase === "building"
        ? waiting
          ? waitLine(waiting, now)
          : of
            ? `${of} concepts ready to study now`
            : view.line
        : view.phase === "stopped"
          ? of
            ? `Stopped at ${of}. Nothing is lost`
            : "Stopped. Nothing is lost"
          : view.phase === "paused"
            ? of
              ? `Paused at ${of}`
              : "Paused"
            : view.phase === "failed"
              ? (view.error ?? friendlyError(unit.error ?? ""))
              : topicsLine(topics);
  const pct = secure && secure.total ? secure.secure / secure.total : 0;
  const action =
    view.phase === "ready" && pack ? (
      <Button size="sm" variant={start?.label === "Continue" ? "default" : "outline"} asChild>
        <Link to={start?.to ?? packBase(pack.id)}>{start?.label ?? "Open"}</Link>
      </Button>
    ) : view.phase === "stopped" ? (
      <Button size="sm" variant="outline" onClick={build}>
        Resume
      </Button>
    ) : view.phase === "not-built" ? (
      <Button size="sm" variant="outline" onClick={build}>
        Build
      </Button>
    ) : view.phase === "failed" ? (
      <Button size="sm" variant="outline" onClick={build}>
        Try again
      </Button>
    ) : view.openable ? (
      <Button size="sm" variant="outline" asChild>
        <Link to={packBase(entry.packId)} aria-label={`Open the ${view.ready} ready concepts of ${unit.title}`}>
          Open
        </Link>
      </Button>
    ) : null;

  return (
    <li id={`unit-${unit.id}`} className="flex scroll-mt-20 flex-wrap items-center gap-x-4 gap-y-2.5 py-3 pl-4 pr-3.5">
      <span className="w-[18px] shrink-0 text-small tabular-nums text-ink-2">{index + 1}</span>
      <span className="flex min-w-0 flex-[1_1_220px] flex-col gap-0.5">
        <span className="truncate text-body font-medium text-ink">{unit.title}</span>
        <span className={`truncate text-caption ${view.phase === "failed" ? "text-danger" : "text-ink-2"}`} role={view.phase === "building" || view.phase === "waiting" ? "status" : undefined}>
          {sub}
          {(view.phase === "stopped" || view.phase === "failed") && view.resumable && (
            <>
              {". "}
              <button type="button" onClick={() => setConfirm(true)} className="underline underline-offset-2 hover:text-ink">
                Discard
              </button>
            </>
          )}
        </span>
      </span>
      <Trailing status={<StatusPill view={view} />} mastery={<MasteryBar value={pct} label={secure ? `${secure.secure} of ${secure.total} concepts secure` : "Not started"} />} action={action} />
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Discard ${view.ready === 1 ? "1 ready concept" : `${view.ready} ready concepts`}?`}
        body="What this build finished is deleted, and the unit goes back to not built. Your progress on it stays."
        keep="Keep them"
        confirm="Discard"
        onConfirm={() => void discardUnitBuild(courseId, unit.id)}
      />
    </li>
  );
}

/** A unit of a course that came with packs and no syllabus (a sample): the same row, always ready. */
export function PackRow({ pack, index, secure }: { pack: Pack; index: number; secure?: { secure: number; total: number } }) {
  const start = useUnitStart(pack);
  const pct = secure && secure.total ? secure.secure / secure.total : 0;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2.5 py-3 pl-4 pr-3.5">
      <span className="w-[18px] shrink-0 text-small tabular-nums text-ink-2">{index + 1}</span>
      <span className="flex min-w-0 flex-[1_1_220px] flex-col gap-0.5">
        <span className="truncate text-body font-medium text-ink">{pack.title}</span>
        <span className="truncate text-caption text-ink-2">{topicsLine(pack.concepts.length, pack.diagrams.length)}</span>
      </span>
      <Trailing
        status={<StatusPill view={{ phase: "ready", ready: 0 }} />}
        mastery={<MasteryBar value={pct} label={secure ? `${secure.secure} of ${secure.total} concepts secure` : "Not started"} />}
        action={
          <Button size="sm" variant={start?.label === "Continue" ? "default" : "outline"} asChild>
            <Link to={start?.to ?? packBase(pack.id)}>{start?.label ?? "Open"}</Link>
          </Button>
        }
      />
    </li>
  );
}
