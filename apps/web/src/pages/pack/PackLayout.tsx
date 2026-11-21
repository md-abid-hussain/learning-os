import { createContext, useContext, useMemo, type ReactNode } from "react";
import { Link, Outlet, useParams } from "react-router";
import { Package } from "lucide-react";
import type { PackState, StudyEvent, EventInput } from "@learning-os/learner-model";
import { stateDocId, type Pack } from "@learning-os/schema";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { usePackRecord } from "@/packs/store";
import type { StoredPack } from "@/packs/repository";
import { packBase } from "@/study/paths";
import { usePackState } from "@/study/usePackState";
import { useStudyDeps } from "@/study/useStudyDeps";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { useTitle } from "@/lib/useTitle";
import { Page } from "../Page";

export interface PackContextValue {
  workspaceId: string;
  stored: StoredPack;
  pack: Pack;
  /** Derived learner state of this pack, from the local event log. */
  state: PackState;
  /** Write a study event (pack id filled in) and update `state` at once. Works offline. */
  record(input: Omit<EventInput, "packId">): Promise<StudyEvent>;
  /** `/w/:wid/packs/:packId` */
  base: string;
}

const PackContext = createContext<PackContextValue | null>(null);

export function usePack(): PackContextValue {
  const value = useContext(PackContext);
  if (!value) throw new Error("usePack must be used inside a pack route");
  return value;
}

/** Test seam: render pack screens with a ready-made pack and state. */
export function PackProvider({ value, children }: { value: PackContextValue; children: ReactNode }) {
  return <PackContext value={value}>{children}</PackContext>;
}

/**
 * Opens a pack from this device's cache and its learner state from the event log, and gives both to the pack's screens.
 * Nothing here needs the network: a pack that is on the device opens offline.
 */
export function PackLayout() {
  const { packId = "" } = useParams();
  const { workspace } = useWorkspace();
  const record = usePackRecord(workspace, packId);
  // Pack ids are only unique inside one workspace, so study data is keyed by both (MD-343).
  const study = usePackState(stateDocId(workspace.id, packId), useStudyDeps());

  const stored = record.load.status === "ready" ? record.load.value : null;
  const ready = record.load.status === "ready" && study.status === "ready" && stored !== null;
  const value = useMemo<PackContextValue | null>(
    () =>
      ready && study.state && stored
        ? { workspaceId: workspace.id, stored, pack: stored.pack, state: study.state, record: study.record, base: packBase(workspace.id, stored.packId) }
        : null,
    // `study.record` is stable per pack; `study.state` changes with each event.
    [ready, study.state, study.record, stored, workspace.id],
  );

  if (record.load.status === "error" || study.status === "error") return <PackProblem
        kind="error"
        onRetry={() => {
          record.reload();
          study.reload();
        }}
      />;
  if (record.load.status === "ready" && stored === null) return <PackProblem kind="missing" />;
  if (!value) return <PackLoading />;
  return (
    <PackContext value={value}>
      <Outlet />
    </PackContext>
  );
}

function PackLoading() {
  useTitle("Pack");
  return (
    <Page>
      <div role="status" className="space-y-4">
        <p className="sr-only">Opening the pack…</p>
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-32 w-full" />
      </div>
    </Page>
  );
}

function PackProblem({ kind, onRetry }: { kind: "missing" | "error"; onRetry?: () => void }) {
  const { workspace } = useWorkspace();
  useTitle("Pack not found");
  return (
    <Page>
      <Empty className="rounded-lg border bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Package aria-hidden />
          </EmptyMedia>
          <h1 tabIndex={-1} className="font-display text-title-m font-semibold outline-none">
            {kind === "missing" ? "This pack isn't on this device" : "We couldn't open this pack"}
          </h1>
          <EmptyDescription>
            {kind === "missing"
              ? "Packs you can study are listed in your Library. A pack from your teacher downloads when you're online."
              : "Your packs are stored in this browser, and it wouldn't open them. Try again, or open your Library."}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <div className="flex flex-wrap justify-center gap-2">
            {kind === "error" && onRetry && (
              <Button onClick={onRetry} className="pointer-coarse:h-11">
                Try again
              </Button>
            )}
            <Button asChild variant={kind === "error" ? "ghost" : "default"} className="pointer-coarse:h-11">
              <Link to={`/w/${workspace.id}/library`}>Open Library</Link>
            </Button>
          </div>
        </EmptyContent>
      </Empty>
    </Page>
  );
}
