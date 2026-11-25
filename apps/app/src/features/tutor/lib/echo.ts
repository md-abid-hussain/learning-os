/**
 * A model that has lost its instructions (an input that overflowed the device, or one it could not follow) can send the
 * question straight back. That is not an answer: it is never saved as one, and the turn is treated as a failed device run.
 */

const words = (text: string): string[] => text.toLowerCase().replace(/\[p\d+\]/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/).filter(Boolean);

/** True for an empty reply, one that equals the question, or one that is the question with a few words added or dropped. */
export function isEcho(reply: string, question: string): boolean {
  const a = words(reply);
  const q = words(question);
  if (a.length === 0) return true;
  if (q.length === 0) return false;
  if (a.join(" ") === q.join(" ")) return true;
  const inQuestion = new Set(q);
  const shared = a.filter((w) => inQuestion.has(w)).length;
  // Nearly every word of the reply is the question's, and it adds little of its own.
  return shared / a.length >= 0.85 && a.length <= q.length + 3 && shared / q.length >= 0.7;
}

export const DEVICE_COULD_NOT = "The device couldn't answer this. Try the cloud, or ask it another way.";

const content = (text: string): string[] => words(text).filter((w) => w.length >= 4);

/**
 * A reply from a model that overflowed: empty, a bare scrap, the question echoed, or text that shares nothing with the question
 * or the material it was given (an unrelated reply). `context` is the text of the passages sent. Cheap on purpose: it only catches
 * the clear cases, so a short real answer or one from general knowledge (it still repeats the question's words) passes.
 */
export function isBadReply(reply: string, question: string, context: string): boolean {
  const clean = reply.replace(/\[p\d+\]/gi, "").trim();
  // A bare "x = 5" or "No." is a real answer; only a scrap of no letters and no digits is not.
  if (clean.length === 0 || (clean.length < 8 && !/[\p{L}\p{N}]/u.test(clean)) || isEcho(reply, question)) return true;
  const mine = content(reply);
  if (mine.length < 8) return false;
  const known = new Set([...content(question), ...content(context)]);
  return mine.filter((w) => known.has(w)).length === 0;
}
