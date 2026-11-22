import { storage } from "@/lib/storage";
import { DEFAULT_MINUTES } from "./today";

/** The choices on the goal step. 25 stays the default until the learner picks one of these. */
export const GOAL_MINUTES = [15, 20, 30, 45, 60] as const;

export interface StudyGoal {
  /** What they are working towards, in their words. Empty until they set one. */
  label: string;
  minutes: number;
}

const accountKey = (uid: string) => `learning-os:goal:${uid}`;
const workspaceKey = (uid: string, workspaceId: string) => `learning-os:goal:${uid}:${workspaceId}`;

function parseGoal(raw: string | null): StudyGoal {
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

/**
 * The goal for this workspace when one has been saved there. Otherwise the account goal, so a choice made
 * before workspaces were stored on their own key is kept. `readGoal(uid)` still reads only the account goal.
 */
export function readGoal(uid: string, workspaceId?: string): StudyGoal {
  if (workspaceId) {
    const scoped = storage.get(workspaceKey(uid, workspaceId));
    if (scoped !== null) return parseGoal(scoped);
  }
  return parseGoal(storage.get(accountKey(uid)));
}

/** Saves on the workspace key when a workspace is given, and on the account key when it is not. */
export function writeGoal(uid: string, goal: StudyGoal, workspaceId?: string) {
  const minutes = GOAL_MINUTES.includes(goal.minutes as (typeof GOAL_MINUTES)[number]) ? goal.minutes : DEFAULT_MINUTES;
  const payload = JSON.stringify({ label: goal.label.trim().slice(0, 80), minutes });
  storage.set(workspaceId ? workspaceKey(uid, workspaceId) : accountKey(uid), payload);
}
