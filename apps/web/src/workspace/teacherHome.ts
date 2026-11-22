import type { Firestore } from "firebase/firestore";
import type { MasteryLevel } from "@learning-os/learner-model";
import { computeChecks } from "@/builder/checks";
import { buildQueue } from "@/exam/queue";
import { listSubmissions, listTests, type TestRow } from "@/exam/tests";
import { getPackRepository } from "@/packs/store";
import { listAssignments } from "@/workspace/assignments";
import { listBatches, listMembers, type BatchRow } from "@/workspace/groups";
import { ACTIVE_WINDOW_MS, computeInsights, loadProgress, type LearnerSummary } from "@/workspace/insights";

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

export interface BatchWeekPart {
  /** Learners active on this pack inside the 7-day window. */
  activeIds: readonly string[];
  /** Learners in the batch. The same count on every pack of that batch. */
  total: number;
  /** This pack's mean level, or null when nobody has opened it. */
  level: number | null;
}

/**
 * Several assignments on one batch are one week row. Active learners are the union, so someone studying two packs
 * counts once. The level is the rounded average of the pack means that exist. `null` (the member list could not be
 * read) or no parts leaves the counts unknown: that is not "0 of 0".
 */
export function mergeBatchWeek(parts: readonly BatchWeekPart[] | null): { active: number | null; total: number | null; level: MasteryLevel | null } {
  if (!parts || parts.length === 0) return { active: null, total: null, level: null };
  const active = new Set<string>();
  const levels: number[] = [];
  let total = 0;
  for (const part of parts) {
    for (const id of part.activeIds) active.add(id);
    if (part.level !== null && Number.isFinite(part.level)) levels.push(part.level);
    total = Math.max(total, part.total);
  }
  const mean = levels.length === 0 ? null : levels.reduce((sum, level) => sum + level, 0) / levels.length;
  return { active: active.size, total, level: levelOf(mean) };
}

/** Learners who opened this pack and were active inside the same 7-day window `computeInsights` uses. */
function activeLearnerIds(learners: readonly { uid: string }[], summaries: readonly LearnerSummary[], now: number): string[] {
  const byUid = new Map(summaries.map((summary) => [summary.uid, summary]));
  const ids: string[] = [];
  for (const learner of learners) {
    const summary = byUid.get(learner.uid);
    if (!summary) continue;
    const opened = summary.counts.conceptsStarted > 0 || summary.counts.attempts > 0 || Object.values(summary.mastery).some((mastery) => mastery.attempts > 0 || mastery.level > 0);
    if (opened && summary.lastActive != null && now - summary.lastActive <= ACTIVE_WINDOW_MS) ids.push(learner.uid);
  }
  return ids;
}

/**
 * What one assigned pack adds to Teacher Home. `progress: null` means the read failed: the pack adds nothing, so a
 * failed read is not counted as every learner being below Practising.
 */
export function signalsForPack(input: {
  packId: string;
  concepts: { id: string; title: string }[];
  batches: { id: string; name: string; learners: { uid: string; name: string }[] }[];
  progress: LearnerSummary[] | null;
  now: number;
}): { weeks: { batchId: string; activeIds: string[]; active: number; total: number; level: MasteryLevel | null; mean: number | null }[]; weak: HomeModel["weak"] } | null {
  if (input.progress === null) return null;
  const weeks: { batchId: string; activeIds: string[]; active: number; total: number; level: MasteryLevel | null; mean: number | null }[] = [];
  let weak: HomeModel["weak"] = null;
  for (const batch of input.batches) {
    const insights = computeInsights({ concepts: input.concepts, learners: batch.learners, summaries: input.progress, now: input.now });
    const activeIds = activeLearnerIds(batch.learners, input.progress, input.now);
    weeks.push({ batchId: batch.id, activeIds, active: activeIds.length, total: insights.learners, level: levelOf(insights.averageLevel), mean: insights.averageLevel });
    const spot = insights.concepts.filter((concept) => concept.weak).sort((a, b) => b.belowCount - a.belowCount)[0];
    if (spot && (!weak || spot.belowCount > weak.below)) {
      weak = { batchId: batch.id, batchName: batch.name, packId: input.packId, title: spot.title, below: spot.belowCount, total: insights.learners };
    }
  }
  return { weeks, weak };
}

/** The test with the most written answers still to confirm, or nothing when every queue is empty. */
export function busiestQueue(counts: readonly { testId: string; count: number }[]): { testId: string; count: number } | null {
  return counts.filter((row) => row.count > 0).sort((a, b) => b.count - a.count)[0] ?? null;
}

/**
 * What Teacher Home can show from batches, tests, progress summaries and local drafts. A failed batch read is thrown,
 * so the page can say the batches could not be read. A failed member read leaves each batch's counts unknown. Any other
 * failed extra read drops that card. It never invents a count.
 */
export async function loadTeacherHome(db: Firestore, workspaceId: string, now = Date.now()): Promise<HomeModel> {
  const [batches, tests, membersRead, assignments] = await Promise.all([
    listBatches(db, workspaceId),
    listTests(db, workspaceId).catch(() => [] as TestRow[]),
    listMembers(db, workspaceId).then(
      (members) => ({ members, failed: false as const }),
      () => ({ members: [], failed: true as const }),
    ),
    listAssignments(db, workspaceId).catch(() => []),
  ]);
  const members = membersRead.members;
  const repo = getPackRepository();
  const summaries = new Map<string, LearnerSummary[]>();
  const unread = new Set<string>();
  const progressFor = async (packId: string): Promise<LearnerSummary[] | null> => {
    if (unread.has(packId)) return null;
    const cached = summaries.get(packId);
    if (cached) return cached;
    try {
      const rows = await loadProgress(db, workspaceId, packId);
      summaries.set(packId, rows);
      return rows;
    } catch {
      unread.add(packId);
      return null;
    }
  };

  let weak: HomeModel["weak"] = null;
  const weekParts = new Map<string, BatchWeekPart[]>();
  // An empty member list is a real read. A thrown one is not: do not treat every batch as having no learners.
  if (!membersRead.failed) {
    for (const assignment of assignments) {
      const stored = await repo.get(workspaceId, assignment.packId, assignment.version).catch(() => null);
      if (!stored) continue;
      const progress = await progressFor(assignment.packId);
      const learnersFor = (batchId: string) =>
        members.filter((member) => member.role === "learner" && member.batchIds.includes(batchId)).map((member) => ({ uid: member.uid, name: member.displayName ?? "Learner" }));
      const signal = signalsForPack({
        packId: assignment.packId,
        concepts: stored.pack.concepts.map((concept) => ({ id: concept.id, title: concept.title })),
        batches: assignment.batchIds.map((batchId) => ({ id: batchId, name: batches.find((batch) => batch.id === batchId)?.name ?? "Batch", learners: learnersFor(batchId) })),
        progress,
        now,
      });
      if (!signal) continue;
      for (const row of signal.weeks) {
        const parts = weekParts.get(row.batchId) ?? [];
        parts.push({ activeIds: row.activeIds, total: row.total, level: row.mean });
        weekParts.set(row.batchId, parts);
      }
      if (signal.weak && (!weak || signal.weak.below > weak.below)) weak = signal.weak;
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
    batches: batches.map((batch) => {
      const week = mergeBatchWeek(membersRead.failed ? null : (weekParts.get(batch.id) ?? []));
      return { id: batch.id, name: batch.name, active: week.active, total: week.total, level: week.level };
    }),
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
