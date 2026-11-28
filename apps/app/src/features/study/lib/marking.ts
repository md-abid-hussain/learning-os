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

const MINUS = /[\u2212\u2012\u2013\u2014]/g;

/** Words that can follow a number in a sentence but are not units ("5 or 6", "5 and"). */
const NOT_UNITS = new Set(["or", "and", "nor", "is", "are", "the", "a", "an", "to", "of", "so", "but", "not", "then", "in", "on", "at", "it", "if", "units", "unit"]);

export interface ParsedAnswer {
  value: number;
  /**
   * The unit written after the number, or null. Lower case, with spaces and the marks between the parts of a compound unit
   * removed, so "kN\u00b7m", "kN m", "kN*m", "kN.m" and "kNm" are all "knm"; a division stays ("m/s").
   */
  unit: string | null;
}

/** Marks a learner or a key may put between the parts of a compound unit: middle dot, dot operator, star, full stop, hyphen. */
const UNIT_JOINERS = "\u00b7\u22c5*.\\-";

const cleanUnit = (raw: string | undefined): string | null | undefined => {
  if (raw === undefined || raw === "") return null;
  // A plain word after the number is not a unit: the answer says more than one thing ("5 or 6", "12 apples and pears").
  const words = raw.split(new RegExp(`[\\s/${UNIT_JOINERS}]+`)).map((w) => w.toLowerCase().replace(/\^?-?[0-9\u00b2\u00b3]+$/, ""));
  if (words.some((w) => NOT_UNITS.has(w))) return undefined;
  return raw
    .toLowerCase()
    .replace(/(?<=[a-z\u00b5\u00b0%\u03c9])-(?=[a-z\u00b5\u00b0%\u03c9])/g, "")
    .replace(/[\s\u00b7\u22c5*.]+/g, "");
};

const MICRO = "\u00b5";
const SUPERS = "\u00b2\u00b3";

/**
 * The one number an answer states, with its unit if it has one, or null when it states none or more than one thing. Accepts
 * what a learner types for a numeric answer: "5", "-3", "2.5", "1/3", "x = 5", "1,200", "0,25", "3.5 m/s", "$x = 5$",
 * "6.02e23", "3 x 10^8", and compound units however they are joined: "24 kN\u00b7m", "24 kN m", "24 kNm", "9.81 m/s^2",
 * "$24\,\text{kN}\cdot\text{m}$". Refuses an expression ("3x + 5") or an answer that says two things ("5 or 6").
 */
export function parseAnswer(input: string): ParsedAnswer | null {
  let t = input
    .replace(MINUS, "-")
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/\$/g, "")
    // LaTeX: \cdot joins units, \times is multiplication, the spacing commands are spaces, and text and roman wrappers go.
    .replace(/\\cdot\b/g, "\u00b7")
    .replace(/\\times\b/g, "\u00d7")
    .replace(/\\[,;:]|\\ /g, " ")
    .replace(/\\!/g, "")
    .replace(/\\(?:left|right|text|mathrm|rm|operatorname)\b/g, "")
    .replace(/[{}]/g, "")
    .trim();
  // "x = 5", "y=-2", "answer: 5". One short word and then = or :
  t = t.replace(/^[A-Za-z][A-Za-z0-9_]{0,12}\s*[=:]\s*/, "").trim();
  t = t.replace(/[.\s]+$/, "");

  // A unit is one or more parts ("kN", "m", "s^2"), joined by a mark, a space or a division: "kN\u00b7m", "kg m/s\u00b2", "m/s".
  const part = String.raw`[A-Za-z\u00b0%${MICRO}\u03a9]+(?:\^?-?[0-9${SUPERS}]+)?`;
  const unitPattern = String.raw`(${part}(?:(?:\s*[/${UNIT_JOINERS}]\s*|\s+)${part})*)`;
  const finish = (value: number | null, rawUnit: string | undefined): ParsedAnswer | null => {
    if (value === null || !Number.isFinite(value)) return null;
    const unit = cleanUnit(rawUnit);
    return unit === undefined ? null : { value, unit };
  };

  // 3 x 10^8, 3 × 10^8, 3 * 10^8, then optional units
  const sci = new RegExp(String.raw`^(-?\d+(?:\.\d+)?)\s*(?:[x\u00d7*\u00b7])\s*10\s*(?:\^|\*\*)\s*\{?\s*(-?\d+)\s*\}?(?:\s*${unitPattern})?$`, "i").exec(t);
  if (sci) return finish(Number(sci[1]) * 10 ** Number(sci[2]), sci[3]);

  // a/b, with optional units after
  const frac = new RegExp(String.raw`^(-?\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)(?:\s*${unitPattern})?$`).exec(t);
  if (frac) return Number(frac[2]) === 0 ? null : finish(Number(frac[1]) / Number(frac[2]), frac[3]);

  // a number: 1,200 (thousands), 0,25 (decimal comma), 2.5, 6.02e23; then optional units such as "m/s", "cm", "%"
  const num = new RegExp(String.raw`^(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:e[+-]?\d+)?|-?\d+,\d{1,2})(?:\s*${unitPattern})?$`, "i").exec(t);
  if (num) {
    const token = num[1]!;
    const decimalComma = /^-?\d+,\d{1,2}$/.test(token);
    return finish(Number(decimalComma ? token.replace(",", ".") : token.replace(/,/g, "")), num[2]);
  }
  return null;
}

/** The number an answer states, ignoring its unit. */
export function parseAnswerNumber(input: string): number | null {
  return parseAnswer(input)?.value ?? null;
}

/** Equal within a relative tolerance too small to matter for anything a learner types. */
export function numbersMatch(a: number, b: number): boolean {
  if (a === b) return true;
  return Math.abs(a - b) <= Math.max(1e-9 * Math.max(Math.abs(a), Math.abs(b)), 1e-12);
}

/**
 * Mark a numeric answer. A key that cannot be read as a number falls back to comparing the text, ignoring case and spaces.
 * When the key has a unit and the learner wrote a different one, the answer is wrong ("5 cm" for "5 m"). A learner who leaves
 * the unit out is not marked down for it.
 */
export function markNumeric(question: Pick<Question, "answer">, written: string): Marked {
  const key = parseAnswer(question.answer);
  if (key === null) {
    const squash = (s: string) => s.replace(/\s+/g, "").toLowerCase();
    return squash(written) === squash(question.answer) ? { outcome: "correct", detail: "match" } : { outcome: "incorrect", detail: "different" };
  }
  const given = parseAnswer(written);
  if (given === null) return { outcome: "incorrect", detail: "no-number" };
  if (key.unit !== null && given.unit !== null && key.unit !== given.unit) return { outcome: "incorrect", detail: "different" };
  return numbersMatch(given.value, key.value) ? { outcome: "correct", detail: "match" } : { outcome: "incorrect", detail: "different" };
}
