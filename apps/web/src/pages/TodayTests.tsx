import { useEffect, useState } from "react";
import { Link } from "react-router";
import { FileCheck } from "lucide-react";
import { useRuntime } from "@/ai/runtime";
import { useAuth } from "@/auth/AuthProvider";
import { getServices } from "@/firebase";
import { getExamStore, type Attempt, type StoredTest } from "@/exam/local";
import { availability } from "@/exam/timing";
import { listMyTests } from "@/exam/tests";
import { getOnePack } from "@/packs/cloud";
import { getPackRepository } from "@/packs/store";
import { useGroup } from "@/workspace/useGroup";

interface Row {
  test: StoredTest;
  downloaded: boolean;
  attempt: Attempt | null;
}

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });

/**
 * "From your teacher": the tests for the learner's batches. Reads the server when it can, keeps each test and its pack on
 * the device before the window opens, and otherwise lists what the device already has, so the list opens offline.
 */
export function TestsFromTeacher() {
  const { workspace, myBatchIds } = useGroup();
  const { user } = useAuth();
  const { online } = useRuntime();
  const uid = user?.uid ?? "";
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const store = getExamStore();
      const db = getServices()?.db;
      if (db && online) {
        const remote = await listMyTests(db, workspace.id, myBatchIds).catch(() => null);
        for (const t of remote ?? []) await store.putTest(workspace.id, t, Date.now());
      }
      const tests = (await store.listTests(workspace.id)).filter((t) => t.batchIds.some((b) => myBatchIds.includes(b)));
      const attempts = await store.listAttempts(workspace.id, uid);
      const repo = getPackRepository();
      const out: Row[] = [];
      for (const test of tests.sort((a, b) => a.opensAt - b.opensAt)) {
        let downloaded = (await repo.get(workspace.id, test.packId, test.version)) !== null;
        if (!downloaded && online && uid) {
          // Fetch the pack now so the test runs with the network off when it opens.
          await getOnePack(uid, workspace.id, test.packId, test.version).catch(() => undefined);
          downloaded = (await repo.get(workspace.id, test.packId, test.version)) !== null;
        }
        out.push({ test, downloaded, attempt: attempts.find((a) => a.testId === test.id) ?? null });
      }
      if (live) setRows(out);
    })().catch(() => live && setRows([]));
    return () => {
      live = false;
    };
  }, [workspace.id, myBatchIds, uid, online]);

  if (!rows || rows.length === 0) return null;
  const now = Date.now();
  return (
    <section aria-labelledby="from-teacher" className="space-y-2">
      <h2 id="from-teacher" className="font-display text-title-s font-semibold">From your teacher</h2>
      <ul className="divide-y rounded-lg border bg-card">
        {rows.map(({ test, downloaded, attempt }) => {
          const state = availability(test, now);
          const done = attempt?.submittedAt != null;
          const label = done ? "See" : attempt ? "Continue" : state === "open" ? "Start" : "Open";
          return (
            <li key={test.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-body font-medium">
                  <FileCheck aria-hidden className="size-4 shrink-0" />
                  {test.title}
                </p>
                <p className="text-caption text-muted-foreground">
                  {done ? "Submitted" : state === "closed" ? "Closed" : `${state === "before" ? "Opens " : "Closes "}${when(state === "before" ? test.opensAt : test.closesAt)}`} · {test.durationMinutes} minutes
                  {downloaded ? " · works offline once downloaded" : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {downloaded && <span className="rounded-full border px-2 py-0.5 text-caption">Downloaded</span>}
                <Link to={`/w/${workspace.id}/tests/${test.id}/take`} className="inline-flex h-9 items-center rounded-md border px-3 text-body font-medium hover:bg-accent pointer-coarse:h-11">
                  {label}
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
