import { collection, getDocs, query, where, type Firestore } from "firebase/firestore";

/*
 * Insights (screen spec S4.4): what a teacher may see of a batch on a pack. The only source is the progress summaries
 * that learners' devices write (`workspaces/{wid}/progress/{uid_pid}`): mastery levels per concept and counters. Never an
 * answer, a note or a raw event: those stay under the learner's own account and the rules do not let staff read them.
 * Relative imports only, so the emulator tests can load this file.
 */

export interface ConceptLevel {
  level: number;
  attempts: number;
}

export interface LearnerSummary {
  uid: string;
  asOf: number;
  lastActive: number | null;
  mastery: Record<string, ConceptLevel>;
  counts: { attempts: number; correct: number; conceptsStarted: number; conceptsSecure: number; activeDays: number; aiOnDevice: number; aiInCloud: number };
}

const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** The summaries of every learner for one pack (staff only; a failed read throws). */
export async function loadProgress(db: Firestore, workspaceId: string, packId: string): Promise<LearnerSummary[]> {
  const snap = await getDocs(query(collection(db, "workspaces", workspaceId, "progress"), where("packId", "==", packId)));
  return snap.docs.map((d) => {
    const mastery: LearnerSummary["mastery"] = {};
    for (const [concept, value] of Object.entries((d.get("mastery") as Record<string, Record<string, unknown>> | undefined) ?? {})) {
      mastery[concept] = { level: Math.max(0, Math.min(4, Math.round(num(value.level)))), attempts: num(value.attempts) };
    }
    const counts = (d.get("counts") as Record<string, unknown> | undefined) ?? {};
    return {
      uid: String(d.get("uid")),
      asOf: num(d.get("asOf")),
      lastActive: typeof d.get("lastActive") === "number" ? (d.get("lastActive") as number) : null,
      mastery,
      counts: { attempts: num(counts.attempts), correct: num(counts.correct), conceptsStarted: num(counts.conceptsStarted), conceptsSecure: num(counts.conceptsSecure), activeDays: num(counts.activeDays), aiOnDevice: num(counts.aiOnDevice), aiInCloud: num(counts.aiInCloud) },
    };
  });
}

export const LEVEL_NAME = ["Not started", "Introduced", "Practising", "Secure", "Mastered"] as const;
/** A concept is weak when at least half of the learners who opened the pack are below this level (Practising). Learners who have not opened it are not counted; with no one started nothing is weak. */
export const WEAK_BELOW_LEVEL = 2;
export const ACTIVE_WINDOW_MS = 7 * 86_400_000;

export interface InsightLearner {
  uid: string;
  name: string;
}

export interface Insights {
  learners: number;
  /** Learners with a summary that shows they opened the pack. */
  started: number;
  activeThisWeek: number;
  /** Learners who have not studied this pack in the last week (including those who never started). */
  inactive: { uid: string; name: string; lastActive: number | null }[];
  /** Mean level over learners who opened the pack (not-opened learners are left out of the mean and out of the weak count). */
  averageLevel: number | null;
  /** Study events in this batch whose AI work ran on the learner's device / in the cloud. Older events and events with no model count in neither. */
  ai: { onDevice: number; inCloud: number; share: number | null };
  /** Learners who have not opened the pack: shown beside the weak count, never counted in it. */
  notStarted: number;
  /** `belowCount` is the number of learners who opened the pack and are below Practising on the concept. */
  concepts: { id: string; title: string; weak: boolean; belowCount: number }[];
  /** One row per learner, one cell per concept: the level, or null when not opened. */
  rows: { uid: string; name: string; cells: (number | null)[]; attempts: number; correct: number }[];
}

/**
 * Work out the batch dashboard from the learners in the batch, the pack's concepts and the summaries. Learners who have
 * no summary count as not opened, and a not-opened learner is left out of the weak rule (not started is not the same as struggling). Pure.
 */
export function computeInsights(args: { concepts: { id: string; title: string }[]; learners: InsightLearner[]; summaries: LearnerSummary[]; now: number }): Insights {
  const { concepts, learners, summaries, now } = args;
  const byUid = new Map(summaries.map((s) => [s.uid, s]));
  const rows = learners.map((l) => {
    const s = byUid.get(l.uid);
    const opened = s && (s.counts.conceptsStarted > 0 || s.counts.attempts > 0 || Object.values(s.mastery).some((m) => m.attempts > 0 || m.level > 0));
    return {
      uid: l.uid,
      name: l.name,
      summary: opened ? s : undefined,
      cells: concepts.map((c) => (opened ? (s!.mastery[c.id]?.level ?? 0) : null)),
      attempts: opened ? s!.counts.attempts : 0,
      correct: opened ? s!.counts.correct : 0,
    };
  });
  const started = rows.filter((r) => r.summary).length;
  const activeThisWeek = rows.filter((r) => r.summary?.lastActive != null && now - r.summary.lastActive <= ACTIVE_WINDOW_MS).length;
  const inactive = rows.filter((r) => !(r.summary?.lastActive != null && now - r.summary.lastActive <= ACTIVE_WINDOW_MS)).map((r) => ({ uid: r.uid, name: r.name, lastActive: r.summary?.lastActive ?? null }));
  const levels = rows.flatMap((r) => r.cells).filter((c): c is number => c !== null);
  const total = rows.length;
  const onDevice = rows.reduce((sum, r) => sum + (r.summary?.counts.aiOnDevice ?? 0), 0);
  const inCloud = rows.reduce((sum, r) => sum + (r.summary?.counts.aiInCloud ?? 0), 0);
  return {
    ai: { onDevice, inCloud, share: onDevice + inCloud > 0 ? onDevice / (onDevice + inCloud) : null },
    learners: total,
    started,
    notStarted: total - started,
    activeThisWeek,
    inactive,
    averageLevel: levels.length > 0 ? levels.reduce((a, b) => a + b, 0) / levels.length : null,
    concepts: concepts.map((c, i) => {
      const belowCount = rows.filter((r) => r.cells[i] !== null && r.cells[i]! < WEAK_BELOW_LEVEL).length;
      return { id: c.id, title: c.title, belowCount, weak: started > 0 && belowCount * 2 >= started };
    }),
    rows: rows.map(({ uid, name, cells, attempts, correct }) => ({ uid, name, cells, attempts, correct })),
  };
}

/** The heatmap as a CSV (learner, concept, level), with cells that start with a formula character neutralised. */
export function insightsCsv(insights: Insights): string {
  const safe = (text: string) => `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
  const lines = ["learner,concept,level"];
  for (const row of insights.rows) insights.concepts.forEach((c, i) => lines.push(`${safe(row.name)},${safe(c.title)},${row.cells[i] === null ? "not opened" : row.cells[i]}`));
  return lines.join("\n");
}

