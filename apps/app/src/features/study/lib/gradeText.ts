/**
 * How a graded criterion is shown (presentation only; the marks are the grader's and are not touched here).
 * A model's reason that only says the criterion again adds nothing to the line above it, so it is left out.
 */
export function restatesCriterion(reason: string, description: string): boolean {
  const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9$]+/g, " ").trim();
  const r = flat(reason);
  const d = flat(description);
  return r.length > 0 && d.length > 0 && (r === d || r.startsWith(d) || d.startsWith(r));
}
