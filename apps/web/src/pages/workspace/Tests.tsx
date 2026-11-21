import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { FileCheck, Plus } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useTitle } from "@/lib/useTitle";
import { availability } from "@/exam/timing";
import { deleteTest, listTests, type TestRow } from "@/exam/tests";
import { listBatches, type BatchRow } from "@/workspace/groups";
import { groupMessage, useLoad } from "@/workspace/useLoad";
import { useGroup } from "@/workspace/useGroup";
import { Page, PageHead } from "../Page";

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const STATE = { before: "Scheduled", open: "Open", closed: "Closed" } as const;

/** Tests: what the workspace has scheduled, with a way into each test's marks to confirm (S4.5, S4.7). */
export function Tests() {
  useTitle("Tests");
  const { db, workspace } = useGroup();
  const [tick, setTick] = useState(0);
  const tests = useLoad(() => (db ? listTests(db, workspace.id) : Promise.resolve([] as TestRow[])), `tests:${workspace.id}:${tick}`);
  const batches = useLoad(() => (db ? listBatches(db, workspace.id) : Promise.resolve([] as BatchRow[])), `batches:${workspace.id}`);
  const batchName = (id: string) => (batches.load.status === "ready" ? batches.load.value.find((b) => b.id === id)?.name : undefined) ?? "a deleted batch";
  const now = Date.now();

  return (
    <Page width="wide">
      <PageHead
        title="Tests"
        sub={`Timed tests for the batches in ${workspace.name}`}
        action={
          <Button asChild className="pointer-coarse:h-11">
            <Link to={`/w/${workspace.id}/tests/new`}>
              <Plus aria-hidden />
              New test
            </Link>
          </Button>
        }
      />
      {tests.load.status === "loading" && <Skeleton className="h-24 w-full" aria-hidden />}
      {tests.load.status === "error" && (
        <Alert variant="neutral" role="status">
          <AlertTitle>The tests couldn't be read</AlertTitle>
          <AlertDescription className="space-y-2 text-foreground">
            <p>{groupMessage({ code: tests.load.code })}</p>
            <Button size="sm" onClick={tests.reload}>Try again</Button>
          </AlertDescription>
        </Alert>
      )}
      {tests.load.status === "ready" && tests.load.value.length === 0 && (
        <Empty className="rounded-lg border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileCheck aria-hidden />
            </EmptyMedia>
            <h2 className="font-display text-title-s font-semibold">No tests yet</h2>
            <EmptyDescription>Build a test from a published pack's questions and schedule it for a batch.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent />
        </Empty>
      )}
      {tests.load.status === "ready" && tests.load.value.length > 0 && (
        <ul className="divide-y rounded-lg border bg-card" aria-label="Tests">
          {tests.load.value.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0">
                <p className="break-words text-body font-medium">
                  {t.title} <span className="font-normal text-muted-foreground">· {STATE[availability(t, now)]}</span>
                </p>
                <p className="text-caption text-muted-foreground">
                  {t.batchIds.map(batchName).join(", ")} · {t.questionIds.length} questions · {t.durationMinutes} minutes · {when(t.opensAt)} to {when(t.closesAt)}
                </p>
              </div>
              <div className="flex gap-1">
                <Button asChild size="sm" variant="outline" className="pointer-coarse:h-11">
                  <Link to={`/w/${workspace.id}/tests/${t.id}/review`}>Marks to confirm</Link>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove ${t.title}`}
                  className="pointer-coarse:h-11"
                  onClick={async () => {
                    if (!db) return;
                    try {
                      await deleteTest(db, workspace.id, t.id);
                      toast("Test removed");
                      setTick((n) => n + 1);
                    } catch (e) {
                      toast(groupMessage(e));
                    }
                  }}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
