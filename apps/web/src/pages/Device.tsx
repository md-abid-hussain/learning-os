import { Link } from "react-router";
import { deviceView, type DeviceView } from "@/ai/deviceView";
import { firstWordSentence } from "@/ai/deviceSpeed";
import { useRuntime } from "@/ai/runtime";
import { devPanelEnabled } from "@/ai/startSwitches";
import { ModelStatus } from "@/components/ai/ModelStatus";
import { RunBadge } from "@/components/ai/RunBadge";
import { ShareMeter } from "@/components/ai/ShareMeter";
import { StartSwitchesPanel } from "@/components/ai/StartSwitchesPanel";
import { WhatRunsWhere } from "@/components/ai/WhatRunsWhere";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { isPhoneDevice } from "@/lib/platform";
import { useTitle } from "@/lib/useTitle";
import { Page, PageHead } from "./Page";

/** The "Now" row: where AI runs on this device right now. */
function nowRow(view: DeviceView, online: boolean): { target: "device" | "cloud" | "queued"; reason: string; text: string } {
  if (isPhoneDevice) {
    return online
      ? { target: "cloud", reason: "this phone has no on-device model", text: "for every task" }
      : { target: "queued", reason: "offline", text: "" };
  }
  switch (view) {
    case "ready":
      return { target: "device", reason: "this device's model is ready", text: "for short tasks" };
    case "downloading":
    case "paused":
      return { target: "cloud", reason: "this device's model isn't ready yet", text: "until the download finishes" };
    default:
      return { target: "cloud", reason: "no on-device model here", text: "for every task" };
  }
}

/**
 * Device readiness: whether this device can tutor offline, the model download without blocking study, what is
 * stored here, and where AI runs. The card and the status-bar chip always agree because both read the runtime.
 */
export function Device() {
  useTitle("This device");
  const runtime = useRuntime();
  const view = deviceView(runtime);
  const now = nowRow(view, runtime.online);
  const firstWord = firstWordSentence(runtime.firstWordMs);

  return (
    <Page>
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to="/settings/device">Settings</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>This device</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <PageHead title="This device" sub="What runs here, what's stored here, and what waits for a connection." />

      <ModelStatus showShare />

      <Card className="gap-3 py-5">
        <CardContent className="space-y-3 px-5">
          <h2 className="font-display text-title-s font-semibold">Where your answers ran</h2>
          <ShareMeter />
          {firstWord && (
            <p className="text-body">
              {firstWord}
              <span className="block text-caption text-muted-foreground">Measured on warm runs, not the first answer after the page opens.</span>
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="gap-3 py-5">
        <CardContent className="space-y-3 px-5">
          <h2 className="font-display text-title-s font-semibold">What runs where</h2>
          <WhatRunsWhere />
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" className="pointer-coarse:h-11">
              <Link to="/settings/hybrid-lab">Open the Hybrid Lab</Link>
            </Button>
            <Button asChild variant="outline" className="pointer-coarse:h-11">
              <Link to="/settings/usage">See your usage</Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      {devPanelEnabled() && (
        <Card className="gap-3 py-5">
          <CardContent className="space-y-3 px-5">
            <h2 className="font-display text-title-s font-semibold">Developer: where tasks start</h2>
            <StartSwitchesPanel />
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 @min-[560px]/stage:grid-cols-2">
        <Card className="gap-3 py-5">
          <CardContent className="space-y-2 px-5">
            <h2 className="font-display text-title-s font-semibold">Stored on this device</h2>
            <p className="text-body text-muted-foreground">Nothing is stored here yet. Packs you download for offline use appear here.</p>
          </CardContent>
        </Card>

        <Card className="gap-3 py-5">
          <CardContent className="space-y-4 px-5">
            <h2 className="font-display text-title-s font-semibold">Where AI runs</h2>
            <p className="text-body text-muted-foreground">
              Short tasks like hints, explanations and grading run on this device when it's ready. Longer tasks, web research and audio use the cloud. Every result shows where it ran.
            </p>
            <dl className="divide-y">
              <div className="flex flex-wrap items-center justify-between gap-2 py-2">
                <dt className="text-body text-muted-foreground">Now</dt>
                <dd className="flex flex-wrap items-center gap-2 text-body">
                  <RunBadge target={now.target} reason={now.reason} />
                  {now.text}
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 py-2">
                <dt className="text-body text-muted-foreground">On-device languages</dt>
                <dd className="text-body">English (other languages use the cloud)</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>
    </Page>
  );
}
