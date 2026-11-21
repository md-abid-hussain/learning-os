import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Trace } from "@learning-os/kernel";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useViewport } from "@/lib/platform";
import { codeCheckLines, handoffLong, MODE_LABEL, SAMPLING_LABEL, modelName, RUN_LABEL, SWITCHED_LABEL, seconds, type RunTargetKind } from "./labels";

export interface TraceInfo {
  /** Identifies the RunBadge that opened the drawer, so that badge can report `aria-expanded`. */
  id: string;
  target: Exclude<RunTargetKind, "none">;
  reason?: string;
  fellBack?: boolean;
  trace?: Trace | null;
}

interface TraceDrawerState {
  openFor: string | null;
  open(info: TraceInfo): void;
  close(): void;
}

const TraceDrawerContext = createContext<TraceDrawerState>({ openFor: null, open: () => {}, close: () => {} });

export const useTraceDrawer = () => useContext(TraceDrawerContext);

/**
 * "Where this ran": opened by any RunBadge. A side panel on desktop and tablet, a bottom sheet on a phone.
 * Learners see where, why and timings; owners and admins also see the model, mode and token estimates.
 */
export function TraceDrawerProvider({ admin, children }: { admin: boolean; children: ReactNode }) {
  const [info, setInfo] = useState<TraceInfo | null>(null);
  const viewport = useViewport();
  const close = useCallback(() => setInfo(null), []);
  const value = useMemo<TraceDrawerState>(() => ({ openFor: info?.id ?? null, open: setInfo, close }), [info, close]);

  const onOpenChange = (open: boolean) => {
    if (!open) close();
  };
  const body = info && <TraceRows info={info} admin={admin} />;
  const title = "Where this ran";
  const description = admin
    ? "Owners and admins also see the model, mode, estimated tokens and estimated cost."
    : "Where this result ran and why.";

  return (
    <TraceDrawerContext value={value}>
      {children}
      {viewport === "phone" ? (
        <Drawer open={info !== null} onOpenChange={onOpenChange}>
          <DrawerContent>
            <DrawerHeader className="text-left">
              <DrawerTitle>{title}</DrawerTitle>
              <DrawerDescription>{description}</DrawerDescription>
            </DrawerHeader>
            <div className="px-4 pb-4">{body}</div>
            <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <DrawerClose asChild>
                <Button variant="secondary" className="w-full pointer-coarse:h-11">
                  Close
                </Button>
              </DrawerClose>
            </div>
          </DrawerContent>
        </Drawer>
      ) : (
        <Sheet open={info !== null} onOpenChange={onOpenChange}>
          <SheetContent side="right" className="w-[380px] max-w-full p-0 sm:max-w-[380px]">
            <SheetHeader className="border-b p-4">
              <SheetTitle className="font-display text-title-s">{title}</SheetTitle>
              <SheetDescription>{description}</SheetDescription>
            </SheetHeader>
            <div className="px-4">{body}</div>
          </SheetContent>
        </Sheet>
      )}
    </TraceDrawerContext>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] items-baseline gap-3 border-b py-3 last:border-b-0">
      <dt className="text-body text-muted-foreground">{label}</dt>
      <dd className="text-body">{children}</dd>
    </div>
  );
}

function TraceRows({ info, admin }: { info: TraceInfo; admin: boolean }) {
  const { trace, target, fellBack } = info;
  const ranOn = fellBack ? SWITCHED_LABEL : RUN_LABEL[target];
  const variant = fellBack ? "cloud" : target;
  const why =
    target === "queued"
      ? "You're offline. This will run when you're back online."
      : trace
        ? handoffLong(trace)
        : info.reason
          ? info.reason.charAt(0).toUpperCase() + info.reason.slice(1) + "."
          : "Not recorded.";

  return (
    <dl className="m-0">
      <Row label="Ran on">
        <Badge variant={variant} className="h-6 px-2.5 text-caption">
          {ranOn}
        </Badge>
      </Row>
      <Row label="Why">{why}</Row>
      {trace?.startOverride && <Row label="Start setting">{trace.startOverride === "local" ? "Switched in this browser" : "Switched by Remote Config"}</Row>}
      {trace && (
        <>
          <Row label="First words after">
            <span className="tabular-nums">{seconds(trace.firstChunkMs)}</span>
          </Row>
          <Row label="Finished after">
            <span className="tabular-nums">{seconds(trace.latencyMs)}</span>
          </Row>
          {codeCheckLines(trace.codeChecks).length > 0 && (
            <Row label="Checked in code">
              <ul className="list-disc space-y-1 pl-4">
                {codeCheckLines(trace.codeChecks).map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </Row>
          )}
          <Row label="Your input">{trace.target === "device" ? "Stayed on this device" : "Sent to the cloud"}</Row>
          {admin && (
            <>
              <Row label="Model">
                <span className="font-mono text-body">{modelName(trace)}</span>
              </Row>
              <Row label="Mode">{MODE_LABEL[trace.mode]}</Row>
              {trace.target === "device" && trace.sampling && <Row label="Sampling">{SAMPLING_LABEL[trace.sampling]}</Row>}
              <Row label="Tokens (est.)">
                <span className="tabular-nums">
                  {trace.inTokensEst.toLocaleString()} in · {trace.outTokensEst.toLocaleString()} out
                </span>
              </Row>
              <Row label="Cloud cost (est.)">{trace.target === "device" ? "None, it ran on this device" : "Not estimated yet"}</Row>
            </>
          )}
        </>
      )}
    </dl>
  );
}
