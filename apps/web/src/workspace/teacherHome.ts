import type { Firestore } from "firebase/firestore";
import type { MasteryLevel } from "@learning-os/learner-model";
import { computeChecks } from "@/builder/checks";
import { buildQueue } from "@/exam/queue";
import { listSubmissions, listTests, type TestRow } from "@/exam/tests";
import { getPackRepository } from "@/packs/store";
import { listAssignments } from "@/workspace/assignments";
import { listBatches, listMembers, type BatchRow } from "@/workspace/groups";
import { computeInsights, loadProgress } from "@/workspace/insights";

export interface HomeBatch {
  id: string;
  name: string;
  active: number | null;
  total: number | null;
  level: MasteryLevel | null;
}

export interface HomeTest {
  id: string;
  title: string;
  meta: string;
}

export interface HomeModel {
  batches: HomeBatch[];
  upcoming: HomeTest[];
  needs: { testId: string; count: number } | null;
  weak: { batchId: string; batchName: string; packId: string; title: string; below: number; total: number } | null;
  built: { packId: string; title: string; reviewCount: number } | null;
}

const levelOf = (value: number | null): MasteryLevel | null => (value === null ? null : (Math.max(0, Math.min(4, Math.round(value))) as MasteryLevel));

/** The test with the most written answers still to confirm, or nothing when every queue is empty. */
export function busiestQueue(counts: readonly { testId: string; count: number }[]): { testId: string; count: number } | null {
  return counts.filter((row) => row.count > 0).sort((a, b) => b.count - a.count)[0] ?? null;
}

/**
 * What Teacher Home can show from batches, tests, progress summaries and local drafts. A failed extra read drops that
 * card; it never invents a count.
 */
export async function loadTeacherHome(db: Firestore, workspaceId: string, now = Date.now()): Promise<HomeModel> {
  const [batches, tests, members, assignments] = await Promise.all([
    listBatches(db, workspaceId).catch(() => [] as BatchRow[]),
    listTests(db, workspaceId).catch(() => [] as TestRow[]),
    listMembers(db, workspaceId).catch(() => []),
    listAssignments(db, workspaceId).catch(() => []),
  ]);
  const repo = getPackRepository();
  const summaries = new Map<string, Awaited<ReturnType<typeof loadProgress>>>();
  const progressFor = async (packId: string) => {
    const cached = summaries.get(packId);
    if (cached) return cached;
    const rows = await loadProgress(db, workspaceId, packId).catch(() => []);
    summaries.set(packId, rows);
    return rows;
  };

  let weak: HomeModel["weak"] = null;
  const week = new Map<string, { active: number; total: number; level: MasteryLevel | null }>();
  for (const assignment of assignments) {
    const stored = await repo.get(workspaceId, assignment.packId, assignment.version).catch(() => null);
    if (!stored) continue;
    const progress = await progressFor(assignment.packId);
    for (const batchId of assignment.batchIds) {
      const learners = members.filter((member) => member.role === "learner" && member.batchIds.includes(batchId)).map((member) => ({ uid: member.uid, name: member.displayName ?? "Learner" }));
      const insights = computeInsights({ concepts: stored.pack.concepts.map((concept) => ({ id: concept.id, title: concept.title })), learners, summaries: progress, now });
      week.set(batchId, { active: insights.activeThisWeek, total: insights.learners, level: levelOf(insights.averageLevel) });
      const spot = insights.concepts.filter((concept) => concept.weak).sort((a, b) => b.belowCount - a.belowCount)[0];
      if (spot && (!weak || spot.belowCount > weak.below)) {
        weak = { batchId, batchName: batches.find((batch) => batch.id === batchId)?.name ?? "Batch", packId: assignment.packId, title: spot.title, below: spot.belowCount, total: insights.learners };
      }
    }
  }

  const queues: { testId: string; count: number }[] = [];
  for (const test of tests) {
    const stored = await repo.get(workspaceId, test.packId, test.version).catch(() => null);
    if (!stored) continue;
    const submissions = await listSubmissions(db, workspaceId, test.id).catch(() => []);
    queues.push({ testId: test.id, count: buildQueue(stored.pack.questions, submissions).length });
  }

  const drafts = (await repo.list(workspaceId)).filter((pack) => pack.origin === "local").sort((a, b) => b.savedAt - a.savedAt);
  const newest = drafts[0];
  let built: HomeModel["built"] = null;
  if (newest) {
    const stored = await repo.get(workspaceId, newest.packId, newest.version);
    const reviewCount = stored ? computeChecks(stored.pack, [], new Set()).length : 0;
    built = { packId: newest.packId, title: newest.title, reviewCount };
  }

  return {
    batches: batches.map((batch) => ({ id: batch.id, name: batch.name, active: week.get(batch.id)?.active ?? null, total: week.get(batch.id)?.total ?? null, level: week.get(batch.id)?.level ?? null })),
    upcoming: upcomingTests(tests, batches, now),
    needs: busiestQueue(queues),
    weak,
    built,
  };
}

function upcomingTests(tests: TestRow[], batches: BatchRow[], now: number): HomeTest[] {
  const name = (id: string) => batches.find((batch) => batch.id === id)?.name ?? "a batch";
  return tests
    .filter((test) => test.closesAt >= now)
    .sort((a, b) => a.opensAt - b.opensAt)
    .slice(0, 5)
    .map((test) => ({
      id: test.id,
      title: test.title,
      meta: `${new Date(test.opensAt).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} · ${test.batchIds.map(name).join(", ")} · ${test.durationMinutes} minutes`,
    }));
}
