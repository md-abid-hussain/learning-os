import type { Question } from "@learning-os/schema";

/**
 * Exact marking in code, with no model: multiple choice compares the chosen option with the key, and a numeric question
 * compares the number the learner wrote with the key. Written answers (`short`, `long`) are graded against the rubric by the
 * Kernel instead (see grading.ts).
 */

export type Marked = { outcome: "correct" | "incorrect"; detail: "match" | "different" | "no-number" };

/** The letter of an option: A, B, C, D. */
export const optionLetter = (index: number): string => String.fromCharCode(65 + index);

export function markMcq(question: Pick<Question, "options" | "answer">, chosen: string | null): Marked {
  if (chosen === null) return { outcome: "incorrect", detail: "different" };
  return chosen === question.answer ? { outcome: "correct", detail: "match" } : { outcome: "incorrect", detail: "different" };
}

const MINUS = /[−‒–—]/g;

/**
 * The one number an answer states, or null when it states none or more than one thing. Accepts what a learner types for a
 * numeric answer: "5", "-3", "2.5", "1/3", "x = 5", "x=5", "1,200", "0,25", "3.5 m/s", "$x = 5$", "6.02e23", "3 x 10^8".
 * Refuses an answer that is an expression ("3x + 5") or says two numbers ("5 or 6"), so a half-right line is not marked right.
 */
export function parseAnswerNumber(input: string): number | null {
  let t = input
    .replace(MINUS, "-")
    .replace(/[  ]/g, " ")
    .replace(/\$/g, "")
    .replace(/\\(?:left|right|,|;|!|text|mathrm)\b/g, "")
    .trim();
  // "x = 5", "y=-2", "answer: 5". One short word and then = or :
  t = t.replace(/^[A-Za-z][A-Za-z0-9_]{0,12}\s*[=:]\s*/, "").trim();
  t = t.replace(/[.\s]+$/, "");

  // 3 x 10^8, 3 * 10^8
  const sci = /^(-?\d+(?:\.\d+)?)\s*(?:[x×*·])\s*10\s*(?:\^|\*\*)\s*\{?\s*(-?\d+)\s*\}?(?:\s+[A-Za-z°%/^0-9²³.\-]*)?$/i.exec(t);
  if (sci) return finite(Number(sci[1]) * 10 ** Number(sci[2]));

  // a/b, with optional units after
  const frac = /^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)(?:\s*[A-Za-z°%]+(?:\/[A-Za-z]+)?)?$/.exec(t);
  if (frac) return Number(frac[2]) === 0 ? null : finite(Number(frac[1]) / Number(frac[2]));

  // a number: 1,200 (thousands), 0,25 (decimal comma), 2.5, 6.02e23; then optional units such as "m/s", "cm", "%"
  const num = /^(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:e[+-]?\d+)?|-?\d+,\d{1,2})(?:\s*(?:[A-Za-z°%µ]+(?:\/[A-Za-z]+)?(?:\^?-?[23²³])?))?$/i.exec(t);
  if (num) {
    const token = num[1]!;
    const decimalComma = /^-?\d+,\d{1,2}$/.test(token);
    return finite(Number(decimalComma ? token.replace(",", ".") : token.replace(/,/g, "")));
  }
  return null;
}

const finite = (n: number): number | null => (Number.isFinite(n) ? n : null);

/** Equal within a relative tolerance too small to matter for anything a learner types. */
export function numbersMatch(a: number, b: number): boolean {
  if (a === b) return true;
  return Math.abs(a - b) <= Math.max(1e-9 * Math.max(Math.abs(a), Math.abs(b)), 1e-12);
}

/** Mark a numeric answer. A key that cannot be read as a number falls back to comparing the text, ignoring case and spaces. */
export function markNumeric(question: Pick<Question, "answer">, written: string): Marked {
  const key = parseAnswerNumber(question.answer);
  if (key === null) {
    const squash = (s: string) => s.replace(/\s+/g, "").toLowerCase();
    return squash(written) === squash(question.answer) ? { outcome: "correct", detail: "match" } : { outcome: "incorrect", detail: "different" };
  }
  const given = parseAnswerNumber(written);
  if (given === null) return { outcome: "incorrect", detail: "no-number" };
  return numbersMatch(given, key) ? { outcome: "correct", detail: "match" } : { outcome: "incorrect", detail: "different" };
}
