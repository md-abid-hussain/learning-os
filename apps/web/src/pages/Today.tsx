import { useEffect, useMemo, useState } from "react";
import { PolicyNotice } from "@/components/PolicyNotice";
import { Link } from "react-router";
import { CalendarRange, Package, Plus } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { deviceView } from "@/ai/deviceView";
import { useRuntime } from "@/ai/runtime";
import { ModelStatus } from "@/components/ai/ModelStatus";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useViewport } from "@/lib/platform";
import { storage } from "@/lib/storage";
import { buildToday } from "@/study/today";
import { readGoal } from "@/study/goal";
import { useWorkspaceStudy } from "@/study/useWorkspaceStudy";
import { useTitle } from "@/lib/useTitle";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { Page, PageHead } from "./Page";
import { TodayPlanView } from "./TodayPlan";
import { TestsFromTeacher } from "./TodayTests";

const NOT_NOW_KEY = "learning-os:model-card-not-now";
const READY_SHOWN_KEY = "learning-os:model-ready-shown";

/** "Thursday, 20 November": weekday, day, month. */
export function todayLabel(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" }).formatToParts(date);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("weekday")}, ${pick("day")} ${pick("month")}`;
}

/**
 * Today, first run: no plan yet. It starts the on-device model download (desktop and tablet), says plainly
 * that tutoring uses the cloud (phone), and offers a first pack. The full Today replaces this once a pack exists.
 */
export function Today() {
  useTitle("Today");
  const { workspace, personalId } = useWorkspace();
  const { user } = useAuth();
  const runtime = useRuntime();
  const view = deviceView(runtime);
  const [notNow, setNotNow] = useState(() => storage.get(NOT_NOW_KEY) === "1");
  // The Ready card shows once after a finished download; after that only the chip shows it.
  const [readyShown] = useState(() => storage.get(READY_SHOWN_KEY) === "1");

  useEffect(() => {
    if (view === "ready") storage.set(READY_SHOWN_KEY, "1");
  }, [view]);

  const study = useWorkspaceStudy(workspace);
  const phone = useViewport() === "phone";
  // The plan is worked out when the screen opens and when the learner's packs or events change.
  const minutes = user ? readGoal(user.uid, workspace.id).minutes : undefined;
  const plan = useMemo(() => (study.status === "ready" ? buildToday(study.inputs, Date.now(), minutes) : null), [study, minutes]);

  const showCard = view === "not-set-up" ? !notNow : view === "ready" ? !readyShown : true;

  return (
    <Page width={plan?.activity ? "wide" : "default"}>
      <PageHead title="Today" sub={phone && plan?.activity && plan.streak.current > 0 ? `${todayLabel()} · ${plan.streak.current}-day streak` : todayLabel()} />
      <PolicyNotice where="learn" />

      {showCard && (
        <ModelStatus
          onNotNow={() => {
            storage.set(NOT_NOW_KEY, "1");
            setNotNow(true);
            // The card (and the button that was focused) is gone: land on the page heading.
            setTimeout(() => document.querySelector<HTMLElement>("#stage h1")?.focus(), 0);
          }}
        />
      )}

      {study.status === "loading" && (
        <div role="status" className="space-y-3">
          <p className="sr-only">Building today's plan…</p>
          <Skeleton className="h-40 w-full" />
        </div>
      )}

      {plan?.activity && <TodayPlanView plan={plan} workspaceId={workspace.id} phone={phone} />}

      {workspace.type !== "personal" && workspace.role === "learner" && <TestsFromTeacher />}

      {study.status !== "loading" && !plan?.activity && (
      <Empty className="rounded-lg border bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CalendarRange aria-hidden />
          </EmptyMedia>
          <h2 className="font-display text-title-s font-semibold">No study plan yet</h2>
          <EmptyDescription>
            Your plan is built from your packs and what you've already mastered. It appears when your teacher assigns a pack or when you add your own notes.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <div className="flex flex-wrap justify-center gap-2 @max-[559px]/stage:w-full @max-[559px]/stage:flex-col">
            {workspace.type === "personal" && (
              <Button asChild variant="secondary" className="pointer-coarse:h-11">
                <Link to={`/w/${workspace.id}/packs/sample-math-8`}>
                  <Package aria-hidden />
                  Open the sample chapter
                </Link>
              </Button>
            )}
            <Button asChild variant="ghost" className="pointer-coarse:h-11">
              <Link to={`/w/${workspace.id}/onboarding/device`}>Get this device ready</Link>
            </Button>
            <Button asChild variant="ghost" className="pointer-coarse:h-11">
              <Link to={`/w/${personalId}/builder/new`}>
                <Plus aria-hidden />
                Add your own notes
              </Link>
            </Button>
          </div>
          <p className="text-caption text-muted-foreground">
            Your own notes become a pack in your Personal workspace. Got an invite link from your teacher? Open it on this device to join.
          </p>
        </EmptyContent>
      </Empty>
      )}
    </Page>
  );
}
