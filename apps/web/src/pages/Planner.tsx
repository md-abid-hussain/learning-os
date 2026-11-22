import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import type { Trace } from "@learning-os/kernel";
import { useAuth } from "@/auth/AuthProvider";
import { getKernel } from "@/ai/runtime";
import { RunBadge } from "@/components/ai/RunBadge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { announce } from "@/lib/live";
import { storage } from "@/lib/storage";
import { useTitle } from "@/lib/useTitle";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { GOAL_MINUTES, readGoal, writeGoal } from "@/study/goal";
import { askRearrange } from "@/study/rearrange";
import { useWorkspaceStudy } from "@/study/useWorkspaceStudy";
import { buildWeek, savedWeekKey, type WeekDay } from "@/study/week";
import { usePolicy } from "@/workspace/policyStore";
import { Page, PageHead } from "./Page";

const restKey = (uid: string) => `learning-os:rest-sundays:${uid}`;

/**
 * Planner (S3.10): the next 7 days from the same on-device planner as Today. Changing the goal or resting on Sunday
 * rebuilds that week in plain code. No model is asked, so the week has no run badge.
 */
export function Planner() {
  useTitle("Planner");
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const study = useWorkspaceStudy(workspace);
  const uid = user?.uid ?? "";
  const [goal, setGoal] = useState(() => readGoal(uid));
  const [rest, setRest] = useState(() => storage.get(restKey(uid)) === "1");
  const [open, setOpen] = useState(false);
  const [draftLabel, setDraftLabel] = useState(goal.label);
  const [draftMinutes, setDraftMinutes] = useState(goal.minutes);
  const [asking, setAsking] = useState(false);
  const [queued, setQueued] = useState(false);
  const [proposal, setProposal] = useState<{ days: WeekDay[]; trace: Trace } | null>(null);
  const [chosen, setChosen] = useState<WeekDay[] | null>(null);
  const policy = usePolicy();

  const now = useMemo(() => Date.now(), [study, goal, rest]);
  const deviceDays = study.status === "ready" ? buildWeek(study.inputs, now, { restSundays: rest, minutes: goal.minutes }) : null;
  const days = proposal?.days ?? chosen ?? deviceDays;
  const weekStoreKey = uid && deviceDays ? savedWeekKey(uid, workspace.id, now) : "";

  useEffect(() => {
    if (!weekStoreKey) return;
    const raw = storage.get(weekStoreKey);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as WeekDay[];
      const usable = Array.isArray(parsed) && parsed.length === 7 && parsed.every((day) => typeof day?.label === "string" && Array.isArray(day.tags));
      if (usable) setChosen((current) => current ?? parsed);
      else storage.remove(weekStoreKey);
    } catch {
      storage.remove(weekStoreKey);
    }
  }, [weekStoreKey]);

  async function rearrange() {
    if (!deviceDays) return;
    const kernel = getKernel();
    if (!kernel) return;
    setAsking(true);
    setQueued(false);
    setProposal(null);
    const result = await askRearrange(kernel, deviceDays, goal.minutes);
    setAsking(false);
    if (result.status === "proposal") setProposal(result);
    else if (result.status === "queued") setQueued(true);
  }

  function dropChosen() {
    setChosen(null);
    if (weekStoreKey) storage.remove(weekStoreKey);
  }

  function toggleRest() {
    const next = !rest;
    setRest(next);
    if (uid) storage.set(restKey(uid), next ? "1" : "0");
    dropChosen();
    announce("Plan updated");
  }

  function saveGoal() {
    const next = { label: draftLabel.trim(), minutes: draftMinutes };
    if (uid) writeGoal(uid, next);
    setGoal(uid ? readGoal(uid) : next);
    dropChosen();
    setOpen(false);
    announce("Plan updated");
  }

  const goalLine = `${goal.label ? `${goal.label} · ` : ""}${goal.minutes} minutes a day`;

  return (
    <Page width="wide">
      <PageHead
        title="Planner"
        sub={goalLine}
        action={
          <Button variant="outline" onClick={() => (setDraftLabel(goal.label), setDraftMinutes(goal.minutes), setOpen(true))} className="pointer-coarse:h-11">
            Change goal
          </Button>
        }
      />

      {study.status === "loading" && (
        <div role="status" className="grid gap-2 @min-[880px]/stage:grid-cols-7">
          <p className="sr-only">Building today's plan on this device…</p>
          {Array.from({ length: 7 }, (_, index) => (
            <Skeleton key={index} className="h-36" />
          ))}
        </div>
      )}
      {study.status === "error" && (
        <p role="alert" className="text-body">
          That didn't work. Your cards and practice are still in the Library.
        </p>
      )}

      {days && (
        <ol className="grid gap-2 @min-[880px]/stage:grid-cols-7">
          {days.map((day) => (
            <li key={day.key} className={`space-y-2 rounded-lg border bg-card p-3 ${day.today ? "border-primary" : ""}`}>
              <p className="text-caption font-medium">{day.label}</p>
              {day.rest ? (
                <p className="text-body text-muted-foreground">Rest day</p>
              ) : day.tags.length === 0 ? (
                <p className="text-caption text-muted-foreground">Nothing due</p>
              ) : (
                <ul className="space-y-1">
                  {day.tags.map((tag) => (
                    <li key={tag.key} className="text-caption">
                      {tag.label}
                    </li>
                  ))}
                </ul>
              )}
              {!day.rest && day.minutes > 0 && <p className="text-caption text-muted-foreground">~{Math.max(1, Math.round(day.minutes))} min</p>}
            </li>
          ))}
        </ol>
      )}

      <section className="space-y-3 rounded-lg border bg-card p-4">
        <h2 className="font-display text-title-s font-semibold">How this plan is made</h2>
        <p className="text-body text-muted-foreground">Each morning, and after you practise, this device rebuilds the next 7 days from your mastery, due cards and the time you set. Days you miss roll forward.</p>
        <Button variant="outline" aria-pressed={rest} onClick={toggleRest} className="pointer-coarse:h-11">
          {rest && <Check aria-hidden />}
          Rest on Sundays
        </Button>
        {proposal && (
          <div className="flex flex-wrap items-center gap-2">
            <RunBadge target={proposal.trace.target} trace={proposal.trace} />
            <Button
              onClick={() => {
                setChosen(proposal.days);
                if (weekStoreKey) storage.set(weekStoreKey, JSON.stringify(proposal.days));
                setProposal(null);
                announce("Plan updated");
              }}
              className="pointer-coarse:h-11"
            >
              Use this week
            </Button>
            <Button variant="ghost" onClick={() => setProposal(null)} className="pointer-coarse:h-11">
              Keep my plan
            </Button>
          </div>
        )}
        {chosen && !proposal && (
          <Button
            variant="ghost"
            onClick={() => {
              setChosen(null);
              if (weekStoreKey) storage.remove(weekStoreKey);
            }}
            className="pointer-coarse:h-11"
          >
            Back to the device plan
          </Button>
        )}
        {asking && <p role="status">Asking the cloud…</p>}
        {queued && (
          <p role="status" className="text-body">
            You're offline. This will run when you're back online.
          </p>
        )}
        {!policy.policy.deviceOnly && (
          <div className="space-y-1">
            <Button variant="outline" disabled={asking || policy.limitReached || !deviceDays} onClick={() => void rearrange()} className="pointer-coarse:h-11">
              Ask the cloud to rearrange my week
            </Button>
            {policy.limitReached && <p className="text-caption text-muted-foreground">Your workspace has used this month's cloud allowance.</p>}
          </div>
        )}
      </section>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change goal</DialogTitle>
          </DialogHeader>
          <label className="block space-y-1">
            <span className="text-caption text-muted-foreground">What are you working towards?</span>
            <Input value={draftLabel} onChange={(event) => setDraftLabel(event.target.value)} maxLength={80} />
          </label>
          <label className="block space-y-1">
            <span className="text-caption text-muted-foreground">Time on a normal day</span>
            <select className="h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11" value={draftMinutes} onChange={(event) => setDraftMinutes(Number(event.target.value))}>
              {!GOAL_MINUTES.includes(draftMinutes as (typeof GOAL_MINUTES)[number]) && <option value={draftMinutes}>{draftMinutes} minutes</option>}
              {GOAL_MINUTES.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} minutes
                </option>
              ))}
            </select>
          </label>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} className="pointer-coarse:h-11">
              Cancel
            </Button>
            <Button onClick={saveGoal} className="pointer-coarse:h-11">
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
