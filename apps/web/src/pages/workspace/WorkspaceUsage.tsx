import { useMemo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getPackRepository } from "@/packs/store";
import { useGroup } from "@/workspace/useGroup";
import { listMembers } from "@/workspace/groups";
import { aggregateWorkspaceUsage, loadWorkspaceAiCounts, type Share } from "@/workspace/usageAggregate";
import { groupMessage, useLoad } from "@/workspace/useLoad";
import { Usage } from "../Usage";

const pct = (s: Share) => (s.share === null ? "–" : `${Math.round(s.share * 100)}%`);

/** The whole workspace: how many study steps used a model, and how many of those ran on the learner's own device. Admins only. */
function WorkspaceSection() {
  const { db, workspace } = useGroup();
  const counts = useLoad(() => (db ? loadWorkspaceAiCounts(db, workspace.id) : Promise.resolve([])), `ai:${workspace.id}`);
  const members = useLoad(() => (db ? listMembers(db, workspace.id) : Promise.resolve([])), `ai-members:${workspace.id}`);
  const packs = useLoad(() => getPackRepository().list(workspace.id), `ai-packs:${workspace.id}`);
  const usage = useMemo(() => {
    if (counts.load.status !== "ready" || members.load.status !== "ready") return null;
    return aggregateWorkspaceUsage(counts.load.value, new Map(members.load.value.map((m) => [m.uid, m.displayName ?? "Learner"])));
  }, [counts.load, members.load]);
  const packTitle = (id: string) => (packs.load.status === "ready" ? packs.load.value.find((p) => p.packId === id)?.title : undefined) ?? id;

  if (counts.load.status === "error") return <p className="text-body text-muted-foreground" role="alert">{groupMessage({ code: counts.load.code })}</p>;
  if (!usage) return <Skeleton className="h-40 w-full" />;
  if (usage.share === null) {
    return <p className="text-body text-muted-foreground">No learner has used an AI-assisted study step yet. The share appears here as they study.</p>;
  }
  return (
    <div className="space-y-4">
      <Card className="gap-1 py-4">
        <CardContent className="space-y-1 px-5">
          <p className="text-caption text-muted-foreground">AI-assisted study steps run on learners' devices</p>
          <p className="font-display text-title-l font-semibold tabular-nums">{pct(usage)}</p>
          <p className="text-caption text-muted-foreground">
            {usage.onDevice} of {usage.onDevice + usage.inCloud} steps, across the workspace. Counts steps whose model answer was used (graded answers, hints, explanations).
          </p>
        </CardContent>
      </Card>
      <Card className="gap-3 py-5">
        <CardContent className="space-y-3 px-5">
          <h3 className="font-display text-title-s font-semibold">By learner</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Learner</TableHead>
                <TableHead className="text-right">On device</TableHead>
                <TableHead className="text-right">Cloud</TableHead>
                <TableHead className="text-right">Share on device</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {usage.learners.map((l) => (
                <TableRow key={l.uid}>
                  <TableCell>{l.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.steps.onDevice}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.steps.inCloud}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(l.steps)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card className="gap-3 py-5">
        <CardContent className="space-y-3 px-5">
          <h3 className="font-display text-title-s font-semibold">By pack</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Pack</TableHead>
                <TableHead className="text-right">On device</TableHead>
                <TableHead className="text-right">Cloud</TableHead>
                <TableHead className="text-right">Share on device</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {usage.packs.map((p) => (
                <TableRow key={p.packId}>
                  <TableCell>{packTitle(p.packId)}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.steps.onDevice}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.steps.inCloud}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(p.steps)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Usage and savings for an owner or admin: the workspace's share from the progress summaries learners' devices sync,
 * then this device's own measured figures and estimated saving.
 */
export function WorkspaceUsagePage() {
  const { workspace } = useGroup();
  return (
    <Usage
      showMoney
      title="Usage and savings"
      above={
        <section aria-labelledby="ws-usage" className="space-y-3">
          <h2 id="ws-usage" className="font-display text-title-s font-semibold">{workspace.name}</h2>
          <WorkspaceSection />
        </section>
      }
    />
  );
}
