/**
 * An answer from general knowledge (nothing the model was given or found covered it) is marked with a line the model writes
 * first, so the screen can show a short tag on the answer instead of a sentence in it (MD-511).
 */
export const GENERAL_MARK = "[GENERAL]";

/** What the tag on such an answer says. */
export const GENERAL_TAG = "Not in your material";

/** The instruction every answering prompt carries, in place of "say that you are using general knowledge". */
export const GENERAL_RULE = `If nothing you were given or found covers the question, answer from general knowledge and put the line ${GENERAL_MARK} first. Do not write that it is not in their material, the lesson or the passages: the app shows that.`;

const ANY_MARK = /[ \t]*\[GENERAL\][ \t]*(?:\r?\n)?/gi;

/** The answer without the mark, and whether it had one. */
export function splitGeneral(text: string): { text: string; general: boolean } {
  if (!/\[GENERAL\]/i.test(text)) return { text, general: false };
  return { text: text.replace(ANY_MARK, "").trim(), general: true };
}

/** Text still streaming in: the mark is hidden as soon as it starts arriving ("[GEN"). */
export function liveText(text: string): string {
  const head = text.trimStart();
  if (head.length > 0 && head.length < GENERAL_MARK.length && GENERAL_MARK.startsWith(head.toUpperCase())) return "";
  return splitGeneral(text).text;
}
