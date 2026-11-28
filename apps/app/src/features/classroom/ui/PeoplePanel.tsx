import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { ROLE_WORD } from "../lib/classes";
import { listMembers, memberLabel, removeMember, type MemberRow } from "../lib/groups";
import { groupMessage, useLoad } from "../lib/useLoad";
import type { ClassView } from "../ClassroomPage";

/** Everyone in the class, collapsed until opened. The owner and admins can remove someone (who then cannot rejoin until allowed). */
export function PeoplePanel({ cls }: { cls: ClassView }) {
  const { db, membership, person } = cls;
  const { load, reload } = useLoad(() => (db ? listMembers(db, membership.id) : Promise.resolve([] as MemberRow[])), `members:${membership.id}`);
  const canRemove = membership.role === "owner" || membership.role === "admin";

  const [removing, setRemoving] = useState<MemberRow | null>(null);
  async function remove(m: MemberRow) {
    if (!db) return;
    try {
      await removeMember(db, membership.id, m.uid);
      toast("Removed");
      reload();
    } catch (e) {
      toast(groupMessage(e));
    }
  }

  if (load.status === "loading") return <div className="h-11 animate-pulse rounded-[12px] bg-surface-2" aria-hidden />;
  if (load.status === "error") return <p className="text-small text-ink-2">The people couldn't be read. Try again when you're online.</p>;
  const learners = load.value.filter((m) => m.role === "learner").length;
  return (
    <section aria-labelledby="people-h" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="people-h" className="text-h3">People</h2>
        <Chip tone="neutral">{load.value.length} people, {learners} {learners === 1 ? "learner" : "learners"}</Chip>
      </div>
      <ul aria-label="People" className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
        {load.value.map((m) => (
          <li key={m.uid} className="flex min-h-[52px] items-center gap-3 py-2 pl-4 pr-3">
            <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-2 text-caption font-semibold text-ink-2">
              {(memberLabel(m.displayName).trim()[0] ?? "?").toUpperCase()}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-px">
              <p className="truncate text-body font-medium">
                {memberLabel(m.displayName)}
                {m.uid === person.uid ? " (you)" : ""}
              </p>
              <p className="text-caption text-ink-2">{ROLE_WORD[m.role]}</p>
            </div>
            {canRemove && m.role !== "owner" && m.uid !== person.uid && (
              <Button size="sm" variant="ghost" onClick={() => setRemoving(m)}>
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${memberLabel(removing?.displayName)}?`}
        body="They will no longer be a member of this class and will lose access to its units and tests."
        keep="Keep them"
        confirm="Remove"
        onConfirm={() => removing && void remove(removing)}
      />
    </section>
  );
}
