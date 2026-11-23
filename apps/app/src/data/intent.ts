export type Intent = "ask" | "import" | "syllabus" | "command";

export const intentLabels: Record<Intent, string> = {
  ask: "Question",
  import: "Link to import",
  syllabus: "Syllabus",
  command: "Study command",
};

const URL_RE = /^(https?:\/\/|www\.)\S+$/i;
const COMMAND_RE = /^(make|build|create|generate|plan|quiz|summari[sz]e)\b/i;
const STRUCTURE_RE = /\b(week|unit|module|chapter|topic|lecture)s?\s*\d+/gi;

/**
 * Rules-first intent routing for the omnibar (product-spec §3.1): the common cases never need the model; the device
 * model only decides what is left (P2 adds that step). Returns the intent plus the reason, which the preview card shows.
 */
export function classifyIntent(raw: string): { intent: Intent; reason: string } | null {
  const text = raw.trim();
  if (!text) return null;
  if (URL_RE.test(text)) return { intent: "import", reason: "It is a web address" };
  const structured = (text.match(STRUCTURE_RE) ?? []).length;
  const lines = text.split(/\n/).filter((l) => l.trim()).length;
  if (structured >= 3 || (lines >= 6 && text.length > 300)) return { intent: "syllabus", reason: "It looks like a weekly or unit outline" };
  if (COMMAND_RE.test(text)) return { intent: "command", reason: "It asks me to make something" };
  return { intent: "ask", reason: "It reads like a question" };
}
