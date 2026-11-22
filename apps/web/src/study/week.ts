import { buildToday, type TodayInput } from "./today";

export interface WeekDay {
  key: string;
  label: string;
  today: boolean;
  rest: boolean;
  minutes: number;
  tags: { key: string; label: string }[];
}

export interface ProposedDay {
  tags: string[];
  rest: boolean;
}

/** Put a confirmed cloud proposal onto the same seven dates. Topics change; the day labels stay. */
export function applyProposal(days: readonly WeekDay[], proposal: readonly ProposedDay[]): WeekDay[] {
  return days.map((day, index) => {
    const next = proposal[index];
    // A rest day stays a rest day: a model cannot turn it into a work day.
    if (!next || day.rest) return day;
    return {
      ...day,
      rest: next.rest,
      minutes: next.rest ? 0 : day.minutes,
      tags: next.rest ? [] : next.tags.map((label, tag) => ({ key: `${day.key}:${tag}`, label })),
    };
  });
}

const DAY_MS = 86_400_000;

/** A confirmed week belongs to one person, one workspace, and the calendar day it starts. A later day or another workspace does not read it. */
export function savedWeekKey(uid: string, workspaceId: string, dayStart: number): string {
  const date = new Date(dayStart);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `learning-os:week:${uid}:${workspaceId}:${date.getFullYear()}-${month}-${day}`;
}

function labelFor(at: number, today: boolean): string {
  const date = new Date(at);
  const day = date.toLocaleDateString(undefined, { weekday: "short" });
  return `${day} ${date.getDate()}${today ? " · today" : ""}`;
}

/**
 * The next 7 days from the same planner as Today. Each day is ranked at that day's time, so cards that are not due yet
 * wait for the day they are. Sundays can be a rest day. No model is asked.
 */
export function buildWeek(inputs: readonly TodayInput[], now: number, options: { restSundays: boolean; minutes: number }): WeekDay[] {
  return Array.from({ length: 7 }, (_, index) => {
    const at = now + index * DAY_MS;
    const today = index === 0;
    const rest = options.restSundays && new Date(at).getDay() === 0;
    if (rest) return { key: String(index), label: labelFor(at, today), today, rest: true, minutes: 0, tags: [] };
    const plan = buildToday(inputs, at, options.minutes);
    return {
      key: String(index),
      label: labelFor(at, today),
      today,
      rest: false,
      minutes: plan.totalMinutes,
      tags: plan.rows.map((row) => ({ key: row.key, label: row.concept?.title ?? row.title })),
    };
  });
}
