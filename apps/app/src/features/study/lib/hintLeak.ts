import type { Question } from "@learning-os/schema";
import { optionLetter, parseAnswerNumber } from "./marking";

/**
 * A hint must never contain the final answer. Pack hints are checked when a pack is built; a hint the device writes for a
 * wrong attempt is checked here, in code, against the answer key before it is shown. If it leaks, the next hint of the
 * pack's ladder is used instead. The check errs on the side of refusing: a hint that merely mentions the key's number
 * is replaced too.
 */

/** Lower case, with formula markers, spacing and decoration removed, so "$x = 3$" and "x=3" compare equal. */
export function squash(text: string): string {
  return text
    .toLowerCase()
    .replace(/[−‒–—]/g, "-")
    .replace(/\\(?:left|right|text|mathrm|,|;|!)/g, "")
    .replace(/[$\\{}\s*`_]/g, "")
    .replace(/[.,;:!?]+$/g, "");
}

const NUMBER_TOKEN = /(?<![\w.])-?\d+(?:[.,]\d+)?(?:\/\d+(?:\.\d+)?)?(?![\w.]*\w)/g;

/** Every number a text states on its own (not part of a word or a longer expression such as "3x"). */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  const cleaned = text
    .replace(/[−‒–—]/g, "-")
    // \frac{16}{2}, \dfrac{2}{3}: the formulas a model writes (the pack text format is LaTeX) become 16/2, 2/3.
    .replace(/\\[dt]?frac\s*\{\s*(-?\d+(?:\.\d+)?)\s*\}\s*\{\s*(\d+(?:\.\d+)?)\s*\}/g, " $1/$2 ")
    // A number glued to a unit ("8km", "12.5m") is still that number; "3x" is a term and stays as it is.
    .replace(/(\d)(?=(?:cm|mm|km|kg|mg|ml|ms|hrs|hr|mins|min|hz|pa|mol|m|g|l|s|h|j|w)(?![A-Za-z]))/gi, "$1 ")
    .replace(/\$/g, " ");
  for (const match of cleaned.matchAll(NUMBER_TOKEN)) {
    const n = parseAnswerNumber(match[0]);
    if (n !== null) out.push(n);
  }
  return out;
}

const WORDS = (text: string) => text.toLowerCase().replace(/[^a-z0-9À-ɏ=+\-*/^.]+/g, " ").trim().split(/\s+/).filter(Boolean);

/** The "x = 9" statements in a text, squashed: ["x=9"]. */
function assignments(text: string): string[] {
  return [...text.replace(/\$/g, " ").matchAll(/([A-Za-z])\s*=\s*(-?[\d./]+)/g)].map((m) => `${m[1]!.toLowerCase()}=${m[2]}`);
}

/** Does `hint` give away the answer to `question`? */
export function leaksAnswer(hint: string, question: Pick<Question, "type" | "options" | "answer">): boolean {
  const flat = squash(hint);
  if (flat.length === 0) return false;

  if (question.type === "mcq") {
    const correct = squash(question.answer);
    if (correct.length > 0 && flat.includes(correct)) return true;
    const index = (question.options ?? []).indexOf(question.answer);
    if (index >= 0) {
      const letter = optionLetter(index);
      // "the answer is B", "choose (B)", "option B", "B is correct"
      const named = new RegExp(`\\b(?:answer|choose|pick|select|option|choice)\\s*(?:is|:|=)?\\s*\\(?${letter}\\)?(?![a-z])|(?<![A-Za-z])\\(?${letter}\\)?\\s+is\\s+(?:the\\s+)?(?:right|correct|answer)`, "i");
      if (named.test(hint)) return true;
    }
    return false;
  }

  // The statements "x = 9" or "y = 2/3" that the key makes.
  const keyAssignments = assignments(question.answer);
  if (keyAssignments.length > 0) {
    const given = new Set(assignments(hint));
    if (keyAssignments.some((k) => given.has(k))) return true;
  }

  if (question.type === "numeric") {
    const key = parseAnswerNumber(question.answer);
    if (key !== null) {
      // Any number in the hint equal to the key, including "16/2".
      if (numbersIn(hint).some((n) => Math.abs(n - key) <= 1e-9 * Math.max(1, Math.abs(key)))) return true;
    } else if (flat.includes(squash(question.answer))) {
      return true;
    }
    return false;
  }

  // Written answers: a run of six words copied from the key, or the whole short key.
  const keyWords = WORDS(question.answer);
  const hintText = ` ${WORDS(hint).join(" ")} `;
  if (keyWords.length >= 1 && keyWords.length < 6 && hintText.includes(` ${keyWords.join(" ")} `)) return true;
  for (let i = 0; i + 6 <= keyWords.length; i += 1) {
    if (hintText.includes(` ${keyWords.slice(i, i + 6).join(" ")} `)) return true;
  }
  return false;
}

export interface ChosenHint {
  text: string;
  /** The device's own hint was refused, and this is the pack's next hint. */
  fellBack: boolean;
  /** The ladder position used (0 based) when the pack's hint was chosen; null for the device's own. */
  rung: number | null;
}

/**
 * The hint to show for a wrong attempt. `candidate` is what the device wrote. If it leaks the answer, or there is none,
 * the pack's hint at `ladderIndex` is used. When the ladder is used up and the candidate leaks, there is nothing safe to
 * show and the result is null: the screen then says no further hints are available.
 */
export function chooseHint(
  question: Pick<Question, "type" | "options" | "answer" | "hintLadder">,
  ladderIndex: number,
  candidate: string | null,
): ChosenHint | null {
  const text = candidate?.trim() ?? "";
  if (text && !leaksAnswer(text, question)) return { text, fellBack: false, rung: null };
  for (let i = ladderIndex; i < question.hintLadder.length; i += 1) {
    const rung = question.hintLadder[i]!;
    // A pack hint that leaks the key (a bad pack) is skipped as well.
    if (!leaksAnswer(rung, question)) return { text: rung, fellBack: true, rung: i };
  }
  return null;
}

/** The pack's hints that are safe to show: one that leaks the key (a bad pack) is never offered, whatever its rung. */
export function safeLadder(question: Pick<Question, "type" | "options" | "answer" | "hintLadder">): string[] {
  return question.hintLadder.filter((rung) => !leaksAnswer(rung, question));
}
