import type { Pack } from "@learning-os/schema";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { friendlyError, isCloudRefusal } from "@/jobs/labels";
import { useJobWait, useNow, waitLine } from "@/jobs/waits";
import { packBase } from "@/features/study/lib/paths";
import { useUnitStart } from "@/features/study/lib/useUnitStart";
import { discardUnitBuild, startUnitBuild } from "./lib/unitActions";
import type { UnitEntry } from "./lib/useUnitStates";
import { MasteryBar, StatusPill } from "./ui/StatusPill";

/**
 * One unit as a row (approved design §5, Course): number, title and sub-line, status pill, a 110 px mastery bar, then one
 * action. On a narrow page the pill, bar and action wrap to a second line; nothing overlaps.
 */
export function UnitRow({ entry, index, pack, secure }: { entry: UnitEntry; index: number; pack?: Pack; secure?: { secure: number; total: number } }) {
  const { view, unit, courseId, courseTitle } = entry;
  const [confirm, setConfirm] = useState(false);
  const start = useUnitStart(view.phase === "ready" ? pack : undefined);
  const wait = useJobWait(view.job?.id ?? "");
  const waiting = view.job?.state === "running" ? wait : undefined;
  const now = useNow(waiting?.until !== undefined);
  const build = () => void startUnitBuild(courseId, courseTitle, unit);
  const refused = view.phase === "failed" && isCloudRefusal(unit.error);
  const sub =
    view.phase === "ready"
      ? (unit.weeks ?? (pack ? `${pack.concepts.length} concepts` : ""))
      : view.phase === "failed"
        ? (view.error ?? friendlyError(unit.error ?? ""))
        : view.phase === "not-built"
          ? (unit.weeks ?? `${unit.topics.length} topics`)
          : waiting
            ? `${waitLine(waiting, now)}${view.total !== undefined ? `, ${view.ready} of ${view.total} ready` : ""}`
            : view.line;
  const showBar = secure !== undefined && (view.phase === "ready" || view.openable);

  return (
    <li id={`unit-${unit.id}`} className="flex min-h-14 scroll-mt-20 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <span className="w-6 shrink-0 text-small tabular-nums text-ink-2">{index + 1}</span>
      <div className="min-w-0 flex-[1_1_220px]">
        <div className="truncate text-body font-medium text-ink">{unit.title}</div>
        {sub && (
          <div className={`truncate text-caption ${view.phase === "failed" ? "text-danger" : "text-ink-2"}`} role={view.phase === "building" || view.phase === "waiting" ? "status" : undefined}>
            {sub}
          </div>
        )}
      </div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
        <StatusPill view={view} />
        {showBar ? <MasteryBar value={secure!.total ? secure!.secure / secure!.total : 0} label={`${secure!.secure} of ${secure!.total} concepts secure`} /> : <span aria-hidden="true" className="hidden w-[154px] sm:block" />}
        <div className="flex min-w-[88px] items-center justify-end gap-1.5">
          {view.phase === "ready" && pack && (
            <Button asChild>
              <Link to={start?.to ?? packBase(pack.id)}>{start?.label ?? "Open"}</Link>
            </Button>
          )}
          {view.phase !== "ready" && view.openable && (
            <Button variant="outline" asChild>
              <Link to={packBase(entry.packId)} aria-label={`Open the ${view.ready} ready concepts of ${unit.title}`}>
                Open
              </Link>
            </Button>
          )}
          {view.phase === "stopped" && <Button onClick={build}>Resume</Button>}
          {view.phase === "not-built" && <Button onClick={build}>Build</Button>}
          {view.phase === "failed" && (
            <Button variant={refused ? "outline" : "default"} onClick={build}>
              Try again
            </Button>
          )}
          {(view.phase === "stopped" || view.phase === "failed") && view.resumable && (
            <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}>
              Discard
            </Button>
          )}
        </div>
      </div>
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
  return (
    <li className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <span className="w-6 shrink-0 text-small tabular-nums text-ink-2">{index + 1}</span>
      <div className="min-w-0 flex-[1_1_220px]">
        <div className="truncate text-body font-medium text-ink">{pack.title}</div>
        <div className="truncate text-caption text-ink-2">{pack.concepts.length} concepts</div>
      </div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
        <StatusPill view={{ phase: "ready", ready: 0 }} />
        {secure ? <MasteryBar value={secure.total ? secure.secure / secure.total : 0} label={`${secure.secure} of ${secure.total} concepts secure`} /> : <span aria-hidden="true" className="hidden w-[154px] sm:block" />}
        <div className="flex min-w-[88px] items-center justify-end">
          <Button asChild>
            <Link to={start?.to ?? packBase(pack.id)}>{start?.label ?? "Open"}</Link>
          </Button>
        </div>
      </div>
    </li>
  );
}
