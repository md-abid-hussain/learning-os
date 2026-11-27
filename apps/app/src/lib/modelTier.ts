/**
 * Model tiers are internal names ("Argon", "Hydrogen"): they never belong in a title the learner sees. Sample packs were built
 * with the tier in their title ("Gettysburg Address (Argon)"), so titles are cleaned where they enter the app.
 */
const TIER = /\s*[([]\s*(?:gemini[-\s]?\d*[-\s]?)?(?:argon|hydrogen|helium|neon)\s*[)\]]\s*$/i;

export function withoutModelTier(title: string): string {
  const cleaned = title.replace(TIER, "").trim();
  return cleaned || title.trim();
}
