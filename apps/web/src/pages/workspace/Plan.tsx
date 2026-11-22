import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTitle } from "@/lib/useTitle";
import { listMembers, type MemberRow } from "@/workspace/groups";
import { useLoad } from "@/workspace/useLoad";
import { useGroup } from "@/workspace/useGroup";
import { Page, PageHead } from "../Page";

/**
 * Plan (S4.11). Billing is not decided, so the plan name and price stay the spec placeholders.
 * The seat count is the real member list. There is no seat cap to invent a "of 80" against.
 */
export function Plan() {
  useTitle("Plan");
  const { db, workspace } = useGroup();
  const members = useLoad(() => (db ? listMembers(db, workspace.id) : Promise.resolve([] as MemberRow[])), `plan-members:${workspace.id}`);
  const count = members.load.status === "ready" ? members.load.value.length : null;

  return (
    <Page>
      <PageHead title="Plan" sub={workspace.name} />
      <section className="space-y-4 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-caption font-medium uppercase tracking-wide text-muted-foreground">Current plan</p>
            <h2 className="font-display text-title-s font-semibold">[PLAN NAME]</h2>
            <p className="text-body text-muted-foreground">[PRICE] per active seat per month</p>
          </div>
          <Button onClick={() => toast("Plan changes aren't available in this version.")} className="pointer-coarse:h-11">
            Change plan
          </Button>
        </div>
        <div className="space-y-1">
          <h3 className="text-body font-medium">Seats</h3>
          {count === null ? <Skeleton className="h-6 w-32" /> : <p className="text-body text-muted-foreground">{count} {count === 1 ? "member" : "members"}</p>}
        </div>
      </section>
      <section className="space-y-2 rounded-lg border bg-card p-4">
        <h2 className="font-display text-title-s font-semibold">Billing</h2>
        <p className="text-body text-muted-foreground">Billing isn't available yet.</p>
      </section>
    </Page>
  );
}
