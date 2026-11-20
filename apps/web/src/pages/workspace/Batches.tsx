import { useState } from "react";
import { toast } from "sonner";
import { Plus, UserPlus } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useTitle } from "@/lib/useTitle";
import { createBatch, deleteBatch, listBatches, listMembers, renameBatch, type BatchRow, type MemberRow } from "@/workspace/groups";
import { groupMessage, useLoad } from "@/workspace/useLoad";
import { useGroup } from "@/workspace/useGroup";
import { Page, PageHead } from "../Page";
import { InviteDialog, InviteList } from "./Invites";

/** Batches (S4.2): the groups a workspace's learners are in, with their members, and a way to invite learners into one. */
export function Batches() {
  useTitle("Batches");
  const { db, person, workspace } = useGroup();
  const [tick, setTick] = useState(0);
  const batches = useLoad(() => (db ? listBatches(db, workspace.id) : Promise.resolve([] as BatchRow[])), `batches:${workspace.id}:${tick}`);
  const members = useLoad(() => (db ? listMembers(db, workspace.id) : Promise.resolve([] as MemberRow[])), `members:${workspace.id}:${tick}`);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteFor, setInviteFor] = useState<string | null | undefined>(undefined);
  const [renaming, setRenaming] = useState<BatchRow | null>(null);
  const [deleting, setDeleting] = useState<BatchRow | null>(null);
  const [newName, setNewName] = useState("");

  const list = batches.load.status === "ready" ? batches.load.value : [];
  const people = members.load.status === "ready" ? members.load.value : [];

  async function add() {
    if (!db || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await createBatch(db, person, workspace.id, name);
      setName("");
      toast("Batch created");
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
        title="Batches"
        sub={`Groups of learners in ${workspace.name}`}
        action={
          <Button variant="outline" onClick={() => setInviteFor(null)} className="pointer-coarse:h-11">
            <UserPlus aria-hidden />
            Invite learners
          </Button>
        }
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <Field className="min-w-0 flex-1">
          <FieldLabel htmlFor="batch-name">New batch</FieldLabel>
          <Input id="batch-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Batch 8A" disabled={busy} />
        </Field>
        <Button type="submit" disabled={busy || !name.trim()} className="pointer-coarse:h-11">
          <Plus aria-hidden />
          Add batch
        </Button>
      </form>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription className="text-foreground">{error}</AlertDescription>
        </Alert>
      )}

      {batches.load.status === "loading" && <Skeleton className="h-24 w-full" aria-hidden />}
      {batches.load.status === "error" && (
        <Alert variant="neutral" role="status">
          <AlertTitle>The batches couldn't be read</AlertTitle>
          <AlertDescription className="space-y-2 text-foreground">
            <p>{groupMessage({ code: batches.load.code })}</p>
            <Button size="sm" onClick={batches.reload}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {batches.load.status === "ready" && list.length === 0 && (
        <Empty className="rounded-lg border bg-card">
          <EmptyHeader>
            <h2 className="font-display text-title-s font-semibold">No batches yet</h2>
            <EmptyDescription>A batch is a group of learners, like a class. Add one above, then invite learners to it with a link or QR code.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent />
        </Empty>
      )}

      <ul className="grid gap-3 @min-[880px]/stage:grid-cols-2">
        {list.map((b) => {
          const inBatch = people.filter((m) => m.batchIds.includes(b.id));
          const learners = inBatch.filter((m) => m.role === "learner");
          const teachers = inBatch.filter((m) => m.role !== "learner");
          return (
            <li key={b.id} className="space-y-3 rounded-lg border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="break-words font-display text-title-s font-semibold">{b.name}</h2>
                  <p className="text-body text-muted-foreground">
                    {learners.length} {learners.length === 1 ? "learner" : "learners"} · {teachers.length} {teachers.length === 1 ? "teacher" : "teachers"}
                  </p>
                </div>
              </div>
              {inBatch.length > 0 && <p className="break-words text-caption text-muted-foreground">{inBatch.map((m) => m.displayName ?? "Member").join(", ")}</p>}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setInviteFor(b.id)} className="pointer-coarse:h-11">
                  Invite learners
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setRenaming(b);
                    setNewName(b.name);
                  }}
                  aria-label={`Rename ${b.name}`}
                  className="pointer-coarse:h-11"
                >
                  Rename
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDeleting(b)} aria-label={`Delete ${b.name}`} className="pointer-coarse:h-11">
                  Delete
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <section aria-labelledby="my-invites" className="space-y-3">
        <h2 id="my-invites" className="font-display text-title-s font-semibold">
          Invite links
        </h2>
        <InviteList batches={list} refreshKey={tick} />
      </section>

      <InviteDialog open={inviteFor !== undefined} onOpenChange={(open) => !open && setInviteFor(undefined)} batches={list} defaultBatchId={inviteFor ?? undefined} onCreated={() => setTick((n) => n + 1)} />

      <Dialog open={renaming !== null} onOpenChange={(open) => !open && setRenaming(null)}>
        <DialogContent>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!db || !renaming || !newName.trim()) return;
              try {
                await renameBatch(db, workspace.id, renaming.id, newName);
                setRenaming(null);
                setTick((n) => n + 1);
              } catch (err) {
                toast(groupMessage(err));
              }
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>Rename batch</DialogTitle>
              <DialogDescription>Members stay in the batch.</DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="batch-rename">Name</FieldLabel>
              <Input id="batch-rename" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} autoFocus />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setRenaming(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!newName.trim()}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {deleting?.name}?</DialogTitle>
            <DialogDescription>The batch is removed. Its members stay in the workspace, and packs assigned to it stop reaching them through this batch.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button autoFocus variant="ghost" onClick={() => setDeleting(null)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                if (!db || !deleting) return;
                try {
                  await deleteBatch(db, workspace.id, deleting.id);
                  toast("Batch deleted");
                  setDeleting(null);
                  setTick((n) => n + 1);
                } catch (e) {
                  toast(groupMessage(e));
                }
              }}
            >
              Delete batch
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
