import { NOTE_TEXT_MAX } from "@/data/notes";

/** What a trimmed copy says it is, so the learner knows to go back for the rest. The note's Open link goes to the concept. */
export const TRIMMED_NOTICE = "*Trimmed to fit a note. Press Open for the full explanation.*";

/** Leave room for the rest of the record (titles, ids) inside the synced size. */
const BUDGET = NOTE_TEXT_MAX - 2_000;

/** An explanation that fits a note as it is, or the part of it that does, cut at a paragraph (else a sentence, else a word) with a notice. */
export function fitExplanation(text: string, budget = BUDGET): { text: string; trimmed: boolean } {
  if (text.length <= budget) return { text, trimmed: false };
  const room = budget - TRIMMED_NOTICE.length - 2;
  const head = text.slice(0, room);
  const half = room / 2;
  const at = [head.lastIndexOf("\n\n"),head.lastIndexOf(". ") + 1, head.lastIndexOf(" ")].find((i) => i > half);
  const kept = (at ? head.slice(0, at) : head).trimEnd();
  return { text: `${kept}\n\n${TRIMMED_NOTICE}`, trimmed: true };
}
