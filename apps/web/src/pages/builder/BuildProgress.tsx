import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { CheckCircle2, CircleAlert, Clock, Loader, MinusCircle, Circle } from "lucide-react";
import { buildReport, type BuildReport, type StepId, type StepStatus } from "@learning-os/pack-builder";
import { indexedDbCheckpointStore, loadJob, type BuilderJob } from "@/ai/buildStore";
import { useRuntime } from "@/ai/runtime";
import { RunBadge } from "@/components/ai/RunBadge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { announce } from "@/lib/live";
import { useTitle } from "@/lib/useTitle";
import { reviewPath } from "@/builder/paths";
import { cancelBuild, isRunning, resumeBuild, useBuild } from "@/builder/runner";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { Page, PageHead } from "../Page";

const STEP_LABEL: Record<StepId, string> = {
  ingest: "Reading",
  outline: "Outlining",
  sections: "Writing questions",
  diagrams: "Drawing diagrams",
  verify: "Checking answers",
  assemble: "Putting the pack together",
};
const STATUS_LABEL: Record<StepStatus, string> = { done: "Done", running: "Running", pending: "Waiting", paused: "Paused", failed: "Failed", skipped: "Skipped" };
const STATUS_ICON: Record<StepStatus, typeof Circle> = { done: CheckCircle2, running: Loader, pending: Circle, paused: Clock, failed: CircleAlert, skipped: MinusCircle };

/** Build progress (S2.2): the cloud build as named steps, what is ready so far, and a way to review it. */
export function BuildProgress() {
  const { packId = "" } = useParams();
  const { workspace } = useWorkspace();
  const runtime = useRuntime();
  const navigate = useNavigate();
  const live = useBuild(packId);
  const [job, setJob] = useState<BuilderJob | null | undefined>(undefined);
  const [stored, setStored] = useState<BuildReport | null | undefined>(undefined);
  const [confirming, setConfirming] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);

  // What was saved: the job (whose build this is) and the last checkpoint, which survives a reload.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const [found, state] = await Promise.all([loadJob(packId), indexedDbCheckpointStore.load(packId)]);
      if (!alive) return;
      setJob(found && found.workspaceId === workspace.id ? found : null);
      setStored(state ? buildReport(state) : null);
    })().catch(() => {
      if (alive) {
        setJob(null);
        setStored(null);
      }
    });
    return () => {
      alive = false;
    };
  }, [packId, workspace.id]);

  const report = live.report ?? stored ?? null;
  useTitle(report ? `Building ${report.title}` : "Building your pack");

  // Reopened after a reload (the checkpoint still says "running") or paused offline and now back online: carry on from
  // the last checkpoint. Each state is tried once, so a build that pauses again does not loop.
  const tried = useRef("");
  useEffect(() => {
    if (!job || stored === undefined || !report || isRunning(packId) || !runtime.online) return;
    const interrupted = report.status === "running";
    if (!interrupted && !(report.status === "paused" && report.pauseReason === "offline")) return;
    const key = `${report.status}:${report.pauseReason ?? ""}`;
    if (tried.current === key) return;
    tried.current = key;
    const done = report.sections.filter((s) => s.status === "done").length;
    if (interrupted && done > 0) toast(`Picked up your build where it stopped: section ${Math.min(done + 1, report.sections.length)} of ${report.sections.length}.`);
    void resumeBuild(job);
  }, [job, stored, report, runtime.online, packId]);

  const stepsOn = job?.steps;
  const steps = (report?.steps ?? []).filter((s) => !(s.id === "diagrams" && stepsOn && !stepsOn.diagrams) && !(s.id === "verify" && stepsOn && !stepsOn.verify));

  // One announcement per step change, not per detail update.
  const last = useRef("");
  useEffect(() => {
    const key = steps.map((s) => `${s.id}:${s.status}`).join(",");
    if (!last.current) {
      last.current = key;
      return;
    }
    if (key !== last.current) {
      const changed = steps.find((s) => !last.current.includes(`${s.id}:${s.status}`));
      last.current = key;
      if (changed) announce(`${STEP_LABEL[changed.id]}: ${STATUS_LABEL[changed.status]}.`);
    }
  });

  if (job === undefined || stored === undefined) {
    return (
      <Page width="wide">
        <div role="status" className="space-y-3">
          <p className="sr-only">Opening your build…</p>
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-40 w-full" />
        </div>
      </Page>
    );
  }
  if (!job && !report && live.error) {
    return (
      <Page>
        <Alert variant="destructive" role="alert">
          <AlertTitle>The build didn't start</AlertTitle>
          <AlertDescription className="text-foreground">{live.error}</AlertDescription>
        </Alert>
      </Page>
    );
  }
  if (!job && !report) {
    return (
      <Page>
        <Alert variant="neutral" role="status">
          <AlertTitle>We can't find this build</AlertTitle>
          <AlertDescription className="text-foreground">
            It may have finished and been opened already. <Link to={`/w/${workspace.id}/library`} className="underline">Back to the Library</Link>
          </AlertDescription>
        </Alert>
      </Page>
    );
  }

  const done = report?.sections.filter((s) => s.status === "done") ?? [];
  const failed = report?.sections.filter((s) => s.status === "failed") ?? [];
  const total = report?.sections.length ?? 0;
  const complete = report?.status === "complete" || report?.status === "complete-with-flags";
  const pausedOffline = report?.status === "paused" && (report.pauseReason === "offline" || !runtime.online);
  const cloudLimit = report?.status === "paused" && report.pauseReason === "cloud-limit";
  const busy = report?.status === "paused" && report.pauseReason === "rate-limited";
  const cancelled = report?.status === "paused" && report.pauseReason === "aborted";
  const reviewTo = reviewPath(workspace.id, packId);
  const needReview = report?.flags.filter((f) => f.severity !== "info").length ?? 0;

  function runningDetail(id: StepId, status: StepStatus, detail?: string): string | undefined {
    if (id === "sections" && status !== "done" && total > 0) {
      const next = report?.sections.find((s) => s.status !== "done");
      return `Section ${Math.min(done.length + 1, total)} of ${total}${next ? ` · ${next.title}` : ""}`;
    }
    if (status === "running" && busy) return "Busy right now. We'll retry in a moment.";
    return detail;
  }

  return (
    <Page width="wide">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>Pack Builder</BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{report?.title ?? job?.title ?? "Your pack"}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <PageHead
        title="Building your pack"
        sub={job ? `${job.title} · ${job.level}` : report?.title}
        action={
          !complete && (
            <Button variant="ghost" onClick={() => setConfirming(true)} disabled={cancelled || !(live.active || report?.status === "paused")} className="pointer-coarse:h-11">
              Cancel build
            </Button>
          )
        }
      />

      {pausedOffline && (
        <Alert variant="neutral" role="status">
          <AlertTitle>Paused while you're offline</AlertTitle>
          <AlertDescription className="text-foreground">The build continues when you're back online. Nothing is lost.</AlertDescription>
        </Alert>
      )}
      {cloudLimit && (
        <Alert variant="warning" role="status">
          <AlertTitle>Your workspace has used today's cloud allowance</AlertTitle>
          <AlertDescription className="text-foreground">This advisory limit pauses pack builds until it resets. An admin can raise it. Learners can keep studying published packs.</AlertDescription>
        </Alert>
      )}
      {cancelled && (
        <Alert variant="neutral" role="status">
          <AlertTitle>The build is cancelled</AlertTitle>
          <AlertDescription className="space-y-2 text-foreground">
            <p>Sections that are ready stay in the draft. You can build the rest later.</p>
            {job && (
              <Button size="sm" onClick={() => void resumeBuild(job)} className="pointer-coarse:h-11">
                Build the rest
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {(report?.status === "failed" || failed.length > 0) && !complete && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>{failed.length > 1 ? `${failed.length} sections didn't build` : "A section didn't build"}</AlertTitle>
          <AlertDescription className="space-y-2 text-foreground">
            <p>The cloud was busy or didn't answer after several tries. Try again, or remove them and publish the rest.</p>
            {job && !live.active && (
              <Button size="sm" onClick={() => void resumeBuild(job, "failed")} className="pointer-coarse:h-11">
                Try again
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {live.error && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>The build stopped</AlertTitle>
          <AlertDescription className="text-foreground">{live.error}</AlertDescription>
        </Alert>
      )}

      {complete ? (
        <Card className="py-0">
          <CardContent className="space-y-3 p-5">
            <div className="flex items-center gap-2">
              <CheckCircle2 aria-hidden className="size-5 text-success" />
              <h2 className="font-display text-title-s font-semibold">Your pack is ready to review</h2>
            </div>
            <p className="text-body">
              {report!.counts.concepts} concepts · {report!.counts.questions} questions · {report!.counts.diagrams} diagrams.{" "}
              {needReview > 0 ? `${needReview} ${needReview === 1 ? "item needs" : "items need"} your review before publishing.` : "Nothing needs your review."}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => navigate(reviewTo)} className="pointer-coarse:h-11">
                Review pack
              </Button>
              <RunBadge target="cloud" reason="built once, for every learner" />
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 @min-[880px]/stage:grid-cols-[3fr_2fr]">
        <Card className="py-0">
          <CardContent className="space-y-4 p-5">
            <ol className="space-y-3" aria-label="Build steps" aria-live="polite">
              {steps.map((step) => {
                const Icon = STATUS_ICON[step.status];
                const detail = runningDetail(step.id, step.status, step.error ?? step.detail);
                return (
                  <li key={step.id} className="flex items-start gap-3">
                    <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${step.status === "running" ? "animate-spin motion-reduce:animate-none" : ""} ${step.status === "failed" ? "text-destructive" : step.status === "done" ? "text-success" : "text-muted-foreground"}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-body font-medium">{STEP_LABEL[step.id]}</p>
                      {detail && <p className="break-words text-caption text-muted-foreground">{detail}</p>}
                      {step.status === "skipped" && step.id !== "ingest" && <p className="text-caption text-muted-foreground">Skipped. The pack works without it.</p>}
                      {pausedOffline && step.status === "paused" && <RunBadge target="queued" reason="will run when online" />}
                    </div>
                    <span className="text-caption text-muted-foreground">{STATUS_LABEL[step.status]}</span>
                  </li>
                );
              })}
              {steps.length === 0 && <li className="text-body text-muted-foreground">Starting…</li>}
            </ol>
            {!complete && <p className="text-body text-muted-foreground">You can keep working. If you close this tab, we'll pick up where we left off.</p>}
          </CardContent>
        </Card>

        <Card className="py-0">
          <CardContent className="space-y-3 p-5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-title-s font-semibold">Ready so far</h2>
              {total > 0 && (
                <span className="text-caption text-muted-foreground">
                  {done.length} of {total} concepts
                </span>
              )}
            </div>
            {done.length > 0 ? (
              <ul className="space-y-2">
                {done.map((s) => (
                  <li key={s.conceptId} className="flex items-start gap-2">
                    <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
                    <div className="min-w-0">
                      <p className="break-words text-body">{s.title}</p>
                      <p className="text-caption text-muted-foreground">
                        {s.questions} {s.questions === 1 ? "question" : "questions"}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body text-muted-foreground">Concepts appear here as they are written.</p>
            )}
            {failed.map((s) => (
              <div key={s.conceptId} className="flex items-start justify-between gap-2 text-body text-destructive">
                <span className="break-words">{s.title} didn't finish.</span>
                {job && !live.active && (
                  <Button variant="link" size="sm" className="h-auto p-0" onClick={() => void resumeBuild(job, [s.conceptId])}>
                    Try this section again
                  </Button>
                )}
              </div>
            ))}
            {!complete && done.length > 0 && <p className="text-caption text-muted-foreground">Review opens once the draft is put together.</p>}
          </CardContent>
        </Card>
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent onOpenAutoFocus={(event) => (event.preventDefault(), keep.current?.focus())}>
          <DialogHeader>
            <DialogTitle>Cancel this build?</DialogTitle>
            <DialogDescription>Sections that are ready stay in the draft. You can build the rest later.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button ref={keep} onClick={() => setConfirming(false)}>
              Keep building
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                cancelBuild(packId);
                setConfirming(false);
                // A paused build that is not running in this tab has nothing to abort: mark it stopped on screen.
                if (!isRunning(packId)) toast("Build cancelled");
              }}
            >
              Cancel build
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
