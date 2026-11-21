import { useState } from "react";
import { toast } from "sonner";
import { UserPlus } from "lucide-react";
import type { Role } from "@learning-os/schema";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useTitle } from "@/lib/useTitle";
import { useOverlay } from "@/lib/useOverlay";
import { listBatches, listMembers, removeMember, updateMember, type MemberRow } from "@/workspace/groups";
import { groupMessage, useLoad } from "@/workspace/useLoad";
import { ROLE_LABEL, useGroup } from "@/workspace/useGroup";
import { Page, PageHead } from "../Page";
import { InviteDialog, InviteList } from "./Invites";

/** Roles one person may give another, by the giver's role: the Owner any but Owner, an Admin only Teacher and Learner (the rules agree). */
const ASSIGNABLE: Partial<Record<Role, Role[]>> = { owner: ["admin", "teacher", "learner"], admin: ["teacher", "learner"] };
/** Whether the caller may change or remove this member at all. */
const canManage = (me: Role, them: Role) => (me === "owner" && them !== "owner") || (me === "admin" && (them === "teacher" || them === "learner"));

/** Members and invites (S4.9): who is in the workspace with their role and batches, changing roles, removing people, and invite links. */
export function Members() {
  useTitle("Members");
  const { db, person, workspace } = useGroup();
  const invite = useOverlay("invite");
  const [refresh, setRefresh] = useState(0);
  const members = useLoad(() => (db ? listMembers(db, workspace.id) : Promise.resolve([] as MemberRow[])), `members:${workspace.id}:${refresh}`);
  const batches = useLoad(() => (db ? listBatches(db, workspace.id) : Promise.resolve([])), `batches:${workspace.id}`);
  const batchList = batches.load.status === "ready" ? batches.load.value : [];
  const [editing, setEditing] = useState<MemberRow | null>(null);
  const [removing, setRemoving] = useState<MemberRow | null>(null);

  return (
    <Page width="wide">
      <PageHead
        title="Members"
        sub={`Who is in ${workspace.name}, and their role`}
        action={
          <Button onClick={() => invite.setOpen(true)} className="pointer-coarse:h-11">
            <UserPlus aria-hidden />
            Invite people
          </Button>
        }
      />

      <section aria-labelledby="members-h" className="space-y-3">
        <h2 id="members-h" className="font-display text-title-s font-semibold">
          People
        </h2>
        {members.load.status === "loading" && <Skeleton className="h-24 w-full" aria-hidden />}
        {members.load.status === "error" && (
          <Alert variant="neutral" role="status">
            <AlertTitle>The members couldn't be read</AlertTitle>
            <AlertDescription className="space-y-2 text-foreground">
              <p>{groupMessage({ code: members.load.code })}</p>
              <Button size="sm" onClick={members.reload}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {members.load.status === "ready" && (
          <ul className="divide-y rounded-lg border bg-card" aria-label="Members">
            {members.load.value.map((m) => (
              <li key={m.uid} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="break-words text-body font-medium">
                    {m.displayName ?? "Member"}
                    {m.uid === person.uid && <span className="font-normal text-muted-foreground"> (you)</span>}
                  </p>
                  <p className="text-caption text-muted-foreground">
                    {ROLE_LABEL[m.role]}
                    {m.batchIds.length > 0 ? ` · ${m.batchIds.map((id) => batchList.find((b) => b.id === id)?.name ?? "a batch").join(", ")}` : ""}
                  </p>
                </div>
                {m.uid !== person.uid && canManage(workspace.role, m.role) && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setEditing(m)} aria-label={`Change role or batches for ${m.displayName ?? "this member"}`} className="pointer-coarse:h-11">
                      Edit
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(m)} aria-label={`Remove ${m.displayName ?? "this member"}`} className="pointer-coarse:h-11">
                      Remove
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="invites-h" className="space-y-3">
        <h2 id="invites-h" className="font-display text-title-s font-semibold">
          Invites
        </h2>
        <InviteList batches={batchList} refreshKey={refresh} />
      </section>

      <InviteDialog open={invite.open} onOpenChange={invite.setOpen} batches={batchList} onCreated={() => setRefresh((n) => n + 1)} />

      <EditMember
        member={editing}
        batches={batchList}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          setRefresh((n) => n + 1);
        }}
      />

      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removing?.displayName ?? "this member"}?</DialogTitle>
            <DialogDescription>They lose access to {workspace.name} straight away. Their own notes and work on their device are not touched. Invite links they created stop working.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button autoFocus variant="ghost" onClick={() => setRemoving(null)}>
              Keep them
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                if (!db || !removing) return;
                try {
                  await removeMember(db, workspace.id, removing.uid);
                  toast("Member removed");
                  setRemoving(null);
                  setRefresh((n) => n + 1);
                } catch (e) {
                  toast(groupMessage(e));
                }
              }}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function EditMember({ member, batches, onClose, onSaved }: { member: MemberRow | null; batches: { id: string; name: string }[]; onClose(): void; onSaved(): void }) {
  const { db, workspace } = useGroup();
  const options = ASSIGNABLE[workspace.role] ?? [];
  const [role, setRole] = useState<Role>("learner");
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [for_, setFor] = useState<string | null>(null);
  // Start from the member being edited, once per member.
  if (member && for_ !== member.uid) {
    setFor(member.uid);
    setRole(member.role);
    setChosen(member.batchIds);
    setError(null);
  }
  if (!member && for_ !== null) setFor(null);

  async function save() {
    if (!db || !member) return;
    try {
      await updateMember(db, workspace.id, member.uid, { role, batchIds: chosen });
      toast("Saved");
      onSaved();
    } catch (e) {
      setError(groupMessage(e));
    }
  }

  return (
    <Dialog open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{member?.displayName ?? "Member"}</DialogTitle>
          <DialogDescription>Change their role or the batches they are in.</DialogDescription>
        </DialogHeader>
        <label className="block space-y-1">
          <span className="text-body font-medium">Role</span>
          <select value={role} onChange={(e) => setRole(e.target.value as Role)} className="h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11">
            {options.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-body font-medium">Batches</legend>
          {batches.length === 0 && <p className="text-body text-muted-foreground">No batches yet.</p>}
          {batches.map((b) => (
            <label key={b.id} className="flex items-center gap-3 rounded-lg border p-3 pointer-coarse:min-h-11">
              <input type="checkbox" checked={chosen.includes(b.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, b.id] : c.filter((x) => x !== b.id)))} className="size-4" />
              <span className="text-body">{b.name}</span>
            </label>
          ))}
        </fieldset>
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription className="text-foreground">{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
