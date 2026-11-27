/**
 * The omnibar's front door (plan 3.4, principle 2): only the cases that need no model are decided in code. A bare link is a
 * source to add, a long outline is a syllabus for New course, and offline the device answers. Everything else (questions,
 * "quiz me on unit 2", "add roadmap.sh", "make a plan") goes to the study agent, which picks the action itself.
 */
export type FrontDoor =
  | { kind: "link"; url: string }
  | { kind: "outline" }
  | { kind: "agent" };

const URL_RE = /^(?:https?:\/\/|www\.)\S+$|^[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\/\S*$/i;
const STRUCTURE_RE = /\b(week|unit|module|chapter|topic|lecture)s?\s*\d+/gi;

/** A long outline: three or more numbered weeks or units, or six lines or more of over 300 characters. */
export function looksLikeOutline(text: string): boolean {
  const structured = (text.match(STRUCTURE_RE) ?? []).length;
  const lines = text.split(/\n/).filter((l) => l.trim()).length;
  return structured >= 3 || (lines >= 6 && text.length > 300);
}

export function frontDoor(raw: string): FrontDoor | null {
  const text = raw.trim();
  if (!text) return null;
  if (URL_RE.test(text)) return { kind: "link", url: /^https?:\/\//i.test(text) ? text : `https://${text}` };
  if (looksLikeOutline(text)) return { kind: "outline" };
  return { kind: "agent" };
}
