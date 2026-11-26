import { planInputs, streak, type PackState, type PlanItem, type StreakInfo } from "@learning-os/learner-model";
import type { Pack } from "@learning-os/schema";
import { cardsPath, learnPath, listenPath, practicePath } from "./paths";
import { conceptRows, packLevel, secureCount } from "./overview";

/** The minutes a normal day has until the goal step of onboarding records the learner's own. */
export const DEFAULT_MINUTES = 25;

export interface TodayInput {
  pack: Pack;
  state: PackState;
}

export interface TodayRow {
  key: string;
  kind: PlanItem["kind"];
  packId: string;
  title: string;
  meta: string;
  to: string;
  minutes: number;
  /** The concept this session is about and whether it is one the learner is weak on (shown as a chip). */
  concept?: { title: string; weak: boolean };
  /** Where "Listen" goes: the audio lesson of the row's concept. Rows about one concept only. */
  listenTo?: string;
}

export interface PackProgress {
  packId: string;
  title: string;
  level: 0 | 1 | 2 | 3 | 4;
  /** Something has been studied in this unit (the meter then says "Just started" rather than "Not started"). */
  started: boolean;
  secure: number;
  total: number;
  base: string;
}

export interface TodayPlan {
  /** The learner has studied something in at least one pack. Until then Today shows its first-run layout. */
  activity: boolean;
  streak: StreakInfo;
  rows: TodayRow[];
  totalMinutes: number;
  /** Why each session is there, in plain sentences from the planner. */
  reasons: string[];
  dueCards: number;
  /** Studied today, so an empty plan means "done" rather than "nothing to do". */
  studiedToday: boolean;
  packs: PackProgress[];
}

const minutes = (n: number) => `${Math.max(1, Math.round(n))} min`;

function rowFor(input: TodayInput, item: PlanItem, many: boolean): TodayRow {
  const { pack, state } = input;
  const base = `/study/${pack.id}`;
  const conceptId = item.conceptIds[0];
  const concept = pack.concepts.find((c) => c.id === conceptId);
  const where = many ? `${pack.title} · ` : "";
  const weak = item.reason.code === "weak_concept";
  const key = `${pack.id}:${item.kind}:${item.conceptIds.join(",")}`;

  if (item.kind === "cards") {
    const count = Number(item.reason.params.count ?? item.questionIds.length);
    return { key, kind: "cards", packId: pack.id, title: `Review ${count} ${count === 1 ? "card" : "cards"}`, meta: `${where}${minutes(item.minutes)} · due now`, to: cardsPath(base), minutes: item.minutes };
  }
  const title = concept?.title ?? "";
  const chip = concept ? { title, weak } : undefined;
  if (item.kind === "learn") {
    // Nothing done in this unit yet: say where to start; once something has been, "keep going" is true.
    const reason = state.eventCount === 0 ? "start here" : item.reason.code === "next_new_concept" ? "new concept" : "keep going";
    return { key, kind: "learn", packId: pack.id, title: `Learn: ${title}`, meta: `${where}${minutes(item.minutes)} · ${reason}`, to: learnPath(base, conceptId!), minutes: item.minutes, concept: chip, ...(concept ? { listenTo: listenPath(base, concept.id) } : {}) };
  }
  const n = item.questionIds.length;
  const detail = item.kind === "review" ? "fading, so worth a look" : weak ? "needs more work" : "to secure it";
  const questions = n > 0 ? `${n} ${n === 1 ? "question" : "questions"} · ` : "";
  return {
    key,
    kind: item.kind,
    packId: pack.id,
    title: `${item.kind === "review" ? "Review" : "Practice"}: ${title}`,
    meta: `${where}${minutes(item.minutes)} · ${questions}${detail}`,
    to: practicePath(base, conceptId),
    minutes: item.minutes,
    concept: chip,
    ...(concept ? { listenTo: listenPath(base, concept.id) } : {}),
  };
}

/**
 * Today's plan for a learner, from the planner in the learner model, across every pack on this device. Cards due come first,
 * then weak concepts (never before the concept they wait for), fading ones and the next new concept, each pack's items ranked
 * by the planner and the packs merged by its priority. Everything here is plain code on this device: no model is asked, so
 * nothing on the plan carries a run badge.
 */
export function buildToday(inputs: readonly TodayInput[], now: number, minutesAvailable = DEFAULT_MINUTES): TodayPlan {
  const many = inputs.length > 1;
  const plans = inputs.map((input) => ({ input, plan: planInputs(input.state, input.pack, now, minutesAvailable) }));
  const ranked = plans
    .flatMap(({ input, plan }) => plan.items.map((item) => ({ input, item })))
    .sort((a, b) => b.item.priority - a.item.priority);

  const chosen: typeof ranked = [];
  let total = 0;
  for (const entry of ranked) {
    // The top item is always there, even when it is longer than the time.
    if (chosen.length === 0 || total + entry.item.minutes <= minutesAvailable) {
      chosen.push(entry);
      total += entry.item.minutes;
    }
  }

  const states = inputs.map((i) => i.state);
  const info = streak(states, now);
  return {
    activity: inputs.some((i) => i.state.eventCount > 0),
    streak: info,
    rows: chosen.map(({ input, item }) => rowFor(input, item, many)),
    totalMinutes: total,
    reasons: [...new Set(chosen.map(({ item }) => item.reason.text))],
    dueCards: plans.reduce((sum, p) => sum + p.plan.dueCardCount, 0),
    studiedToday: info.activeToday,
    packs: inputs.map(({ pack, state }) => {
      const rows = conceptRows(pack, state, now);
      return { packId: pack.id, title: pack.title, level: packLevel(rows), started: state.eventCount > 0, secure: secureCount(rows), total: rows.length, base: `/study/${pack.id}` };
    }),
  };
}
