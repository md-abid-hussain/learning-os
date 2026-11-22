import { storage } from "@/lib/storage";
import { DEFAULT_MINUTES } from "./today";

/** The choices on the goal step. 25 stays the default until the learner picks one of these. */
export const GOAL_MINUTES = [15, 20, 30, 45, 60] as const;

export interface StudyGoal {
  /** What they are working towards, in their words. Empty until they set one. */
  label: string;
  minutes: number;
}

const key = (uid: string) => `learning-os:goal:${uid}`;

export function readGoal(uid: string): StudyGoal {
  const raw = storage.get(key(uid));
  if (!raw) return { label: "", minutes: DEFAULT_MINUTES };
  try {
    const value = JSON.parse(raw) as { label?: unknown; minutes?: unknown };
    const minutes = typeof value.minutes === "number" && GOAL_MINUTES.includes(value.minutes as (typeof GOAL_MINUTES)[number]) ? value.minutes : DEFAULT_MINUTES;
    const label = typeof value.label === "string" ? value.label.trim().slice(0, 80) : "";
    return { label, minutes };
  } catch {
    return { label: "", minutes: DEFAULT_MINUTES };
  }
}

export function writeGoal(uid: string, goal: StudyGoal) {
  const minutes = GOAL_MINUTES.includes(goal.minutes as (typeof GOAL_MINUTES)[number]) ? goal.minutes : DEFAULT_MINUTES;
  storage.set(key(uid), JSON.stringify({ label: goal.label.trim().slice(0, 80), minutes }));
}
