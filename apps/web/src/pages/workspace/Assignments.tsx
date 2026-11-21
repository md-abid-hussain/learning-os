import { useState } from "react";
import { toast } from "sonner";
import { ClipboardList, Plus } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { announce } from "@/lib/live";
import { useOverlay } from "@/lib/useOverlay";
import { useTitle } from "@/lib/useTitle";
import { usePackList } from "@/packs/store";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { assignPack, deleteAssignment, listAssignments, type AssignmentRow } from "@/workspace/assignments";
import { listBatches, type BatchRow } from "@/workspace/groups";
import { groupMessage, useLoad } from "@/workspace/useLoad";
import { useGroup } from "@/workspace/useGroup";
import { Page, PageHead } from "../Page";

/** Assignments (S4.3): which published pack each batch has, with due dates, and assigning a pack to batches. */
export function Assignments() {
  useTitle("Assignments");
  const { db, person, workspace } = useGroup();
  const { workspace: wsState } = useWorkspace();
  const overlay = useOverlay("assign");
  const [tick, setTick] = useState(0);
  const batches = useLoad(() => (db ? listBatches(db, workspace.id) : Promise.resolve([] as BatchRow[])), `batches:${workspace.id}`);
  const rows = useLoad(() => (db ? listAssignments(db, workspace.id) : Promise.resolve([] as AssignmentRow[])), `assignments:${workspace.id}:${tick}`);
  const { load: packsLoad } = usePackList(wsState);
  const published = packsLoad.status === "ready" ? packsLoad.value.filter((p) => p.origin === "cloud") : [];
  const batchList = batches.load.status === "ready" ? batches.load.value : [];
  const titleOf = (packId: string) => (packsLoad.status === "ready" ? packsLoad.value.find((p) => p.packId === packId)?.title : undefined) ?? packId;
  const batchName = (id: string) => batchList.find((b) => b.id === id)?.name ?? "a deleted batch";

  const [packId, setPackId] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pack = published.find((p) => p.packId === (packId || published[0]?.packId));

  async function assign() {
    if (!db || !pack || chosen.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await assignPack(db, person, workspace.id, { packId: pack.packId, version: pack.version, batchIds: chosen, dueAt: due ? new Date(`${due}T23:59:00`).getTime() : undefined });
      const message = `${pack.title} assigned to ${chosen.length} ${chosen.length === 1 ? "batch" : "batches"}`;
      toast(message);
      announce(message);
      overlay.setOpen(false);
      setChosen([]);
      setDue("");
      setTick((n) => n + 1);
    } catch (e) {
      setError(groupMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page width="wide">
      <PageHead
        title="Assignments"
        sub={`Packs your batches in ${workspace.name} have`}
        action={
          <Button onClick={() => overlay.setOpen(true)} disabled={published.length === 0 || batchList.length === 0} className="pointer-coarse:h-11">
            <Plus aria-hidden />
            Assign a pack
          </Button>
        }
      />

      {published.length === 0 && packsLoad.status === "ready" && (
        <Alert variant="neutral" role="status">
          <AlertTitle>Publish a pack first</AlertTitle>
          <AlertDescription className="text-foreground">Only a published version can be assigned. Packs you published from this device appear here; use Get packs in the Library for the rest.</AlertDescription>
        </Alert>
      )}
      {batches.load.status === "ready" && batchList.length === 0 && (
        <Alert variant="neutral" role="status">
          <AlertTitle>Create a batch first</AlertTitle>
          <AlertDescription className="text-foreground">Assignments go to batches. Add one on the Batches screen.</AlertDescription>
        </Alert>
      )}

      {rows.load.status === "loading" && <Skeleton className="h-24 w-full" aria-hidden />}
      {rows.load.status === "error" && (
        <Alert variant="neutral" role="status">
          <AlertTitle>The assignments couldn't be read</AlertTitle>
          <AlertDescription className="space-y-2 text-foreground">
            <p>{groupMessage({ code: rows.load.code })}</p>
            <Button size="sm" onClick={rows.reload}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {rows.load.status === "ready" && rows.load.value.length === 0 && (
        <Empty className="rounded-lg border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ClipboardList aria-hidden />
            </EmptyMedia>
            <h2 className="font-display text-title-s font-semibold">Nothing assigned yet</h2>
            <EmptyDescription>Assign a published pack to one or more batches, with an optional due date.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent />
        </Empty>
      )}
      {rows.load.status === "ready" && rows.load.value.length > 0 && (
        <ul className="divide-y rounded-lg border bg-card" aria-label="Assignments">
          {rows.load.value.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0">
                <p className="break-words text-body font-medium">
                  {titleOf(a.packId)} <span className="font-normal text-muted-foreground">· v{a.version}</span>
                </p>
                <p className="text-caption text-muted-foreground">
                  {a.batchIds.map(batchName).join(", ")}
                  {a.dueAt ? ` · due ${new Date(a.dueAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : ""}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove the assignment of ${titleOf(a.packId)}`}
                onClick={async () => {
                  if (!db) return;
                  try {
                    await deleteAssignment(db, workspace.id, a.id);
                    toast("Assignment removed");
                    setTick((n) => n + 1);
                  } catch (e) {
                    toast(groupMessage(e));
                  }
                }}
                className="pointer-coarse:h-11"
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={overlay.open} onOpenChange={(open) => !busy && overlay.setOpen(open)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void assign();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>Assign a pack</DialogTitle>
              <DialogDescription>Learners in the batches you choose get it on their devices the next time they sync.</DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="assign-pack">Pack</FieldLabel>
              <select id="assign-pack" value={pack?.packId ?? ""} onChange={(e) => setPackId(e.target.value)} className="h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11">
                {published.map((p) => (
                  <option key={p.packId} value={p.packId}>
                    {p.title} (v{p.version})
                  </option>
                ))}
              </select>
            </Field>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-body font-medium">Batches</legend>
              {batchList.map((b) => (
                <label key={b.id} className="flex items-center gap-3 rounded-lg border p-3 pointer-coarse:min-h-11">
                  <input type="checkbox" checked={chosen.includes(b.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, b.id] : c.filter((x) => x !== b.id)))} className="size-4" />
                  <span className="text-body">{b.name}</span>
                </label>
              ))}
            </fieldset>
            <Field>
              <FieldLabel htmlFor="assign-due">Due date (optional)</FieldLabel>
              <Input id="assign-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </Field>
            {error && (
              <Alert variant="destructive" role="alert">
                <AlertDescription className="text-foreground">{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => overlay.setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || chosen.length === 0 || !pack}>
                {chosen.length > 0 ? `Assign to ${chosen.length} ${chosen.length === 1 ? "batch" : "batches"}` : "Assign"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
