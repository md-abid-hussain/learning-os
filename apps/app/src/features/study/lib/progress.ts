import { dueWithin, recentActivity, streak, weakConcepts, type DayHistory, type StreakInfo, type WeakConcept } from "@learning-os/learner-model";
import { conceptRows, packLevel, secureCount, type ConceptRow } from "./overview";
import type { TodayInput } from "./today";
import { displayLocale } from "@/lib/locale";

const DAY_MS = 86_400_000;

export interface ProgressPack {
  packId: string;
  title: string;
  /** The course the unit belongs to, named in its row. */
  courseTitle?: string;
  base: string;
  level: 0 | 1 | 2 | 3 | 4;
  started: boolean;
  secure: number;
  total: number;
  rows: ConceptRow[];
  /** Started but not secure, the ones to work on first (from the learner model, never ahead of their prerequisites). */
  weak: (WeakConcept & { title: string; action: ConceptRow["action"] })[];
}

export interface ProgressView {
  /** Any event in any pack. Until then every concept reads Not started and a note says how to begin. */
  activity: boolean;
  streak: StreakInfo;
  secure: number;
  total: number;
  week: { answered: number; correctFirstTime: number };
  cardsDue: number;
  cardsDueNextDay: number;
  /** The last seven days, today first, for the review history. */
  history: DayHistory[];
  packs: ProgressPack[];
}

function weak(pack: TodayInput["pack"], state: TodayInput["state"], rows: ConceptRow[], now: number): ProgressPack["weak"] {
  const byId = new Map(rows.map((r) => [r.concept.id, r]));
  return weakConcepts(state, pack, now).flatMap((w) => {
    const row = byId.get(w.conceptId);
    return row ? [{ ...w, title: row.concept.title, action: row.action }] : [];
  });
}

/** Everything the Progress screen shows, from the learner model's read functions only. Plain code on this device. */
export function buildProgress(inputs: readonly TodayInput[], now: number): ProgressView {
  const states = inputs.map((i) => i.state);
  const activity = recentActivity(states, now, 7);
  const packs = inputs.map(({ pack, state, courseTitle }): ProgressPack => {
    const rows = conceptRows(pack, state, now);
    return { packId: pack.id, title: pack.title, courseTitle, base: `/study/${pack.id}`, level: packLevel(rows), started: state.eventCount > 0, secure: secureCount(rows), total: rows.length, rows, weak: weak(pack, state, rows, now) };
  });
  const nextDay = now + DAY_MS;
  return {
    activity: inputs.some((i) => i.state.eventCount > 0),
    streak: streak(states, now),
    secure: packs.reduce((sum, p) => sum + p.secure, 0),
    total: packs.reduce((sum, p) => sum + p.total, 0),
    week: { answered: activity.answered, correctFirstTime: activity.firstTimeCorrect },
    cardsDue: states.reduce((sum, s) => sum + dueWithin(s, -Infinity, now), 0),
    cardsDueNextDay: states.reduce((sum, s) => sum + dueWithin(s, now, nextDay), 0),
    history: activity.days,
    packs,
  };
}

/** "Not yet", "Today", "Yesterday", "3 days ago", or a date for anything older than a week. */
export function lastPractised(lastSeen: number | null, now: number, locale: string = displayLocale()): string {
  if (lastSeen === null) return "Not yet";
  const days = Math.floor((now - lastSeen) / DAY_MS);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(new Date(lastSeen));
}
