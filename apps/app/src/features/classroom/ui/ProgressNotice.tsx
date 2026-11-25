/** What a learner is told about who sees their progress in a class (tracked claim `privacy-stance`: progress is visible to the workspace's teachers). */
export const PROGRESS_VISIBLE = "Teachers of this class can see your progress on its units: mastery and when you last studied.";

export function ProgressNotice() {
  return <p className="text-small text-ink-2">{PROGRESS_VISIBLE}</p>;
}
