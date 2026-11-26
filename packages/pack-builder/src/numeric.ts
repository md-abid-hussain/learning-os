/**
 * Read a number out of an answer written for people: "3.5 m/s", "1,200", "−4", "3 × 10^8", "6.02e23", "1/2", "1 1/2",
 * "x = 7", ".5", "1.234,5" (a decimal comma), "25%".
 *
 * Rules, so that a key and a computed value are compared the same way every time:
 * - The first number in the text is the answer, except that text after the last "=" or "≈" wins ("v1 = 7" is 7, not 1).
 * - A sign counts only when it stands at the start or after a space, bracket, "=" or similar ("x-5" is 5; "10-5" is 10).
 * - Thousands separators (comma, dot, space, apostrophe) group exactly three digits. A lone comma or dot followed by one,
 *   two or four or more digits is a decimal point. "1,234" is 1234, "1.234" is 1.234, "1.234.567" is 1234567.
 * - A percentage is read as the number written: "25%" is 25, not 0.25. Compare it with a value in the same form.
 * - A fraction with a zero denominator, or any result that is not finite, has no number (undefined), never a wrong one.
 * Units are ignored. Returns undefined when there is no number to read.
 */
const SUPERSCRIPT: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-", "⁺": "+" };

const TOKEN = String.raw`(?:\d{1,3}(?:[,.   '’ ]\d{3})+(?![\d])(?:[.,]\d+)?|\d+(?:[.,]\d+)?|\.\d+)`;
const EXP = String.raw`(?:\^|\*\*)\s*\{?\s*([+-]?\d+)\s*\}?`;
const PATTERN = new RegExp(
  [
    String.raw`(${TOKEN})\s*[×x*·]\s*10\s*${EXP}`, // 1-2: a × 10^b
    String.raw`\b10\s*(?:\^|\*\*)\s*\{?\s*([+-]?\d+)\s*\}?`, // bare 10^b
    String.raw`(\d+)\s+(\d+)\s*\/\s*(\d+)`, // mixed number
    String.raw`(${TOKEN})\s*\/\s*(\d+(?:\.\d+)?)`, // fraction
    String.raw`(${TOKEN})(?:[eE]([+-]?\d+))?`, // plain, optional exponent
  ].join("|"),
  "i",
);

/** One numeric token with separators, read as a number; undefined if it is not a number. */
function readToken(token: string): number | undefined {
  const t = token.replace(/[   '’ ]/g, "");
  const dots = (t.match(/\./g) ?? []).length;
  const commas = (t.match(/,/g) ?? []).length;
  let canonical: string;
  if (dots > 0 && commas > 0) {
    const decimalIsComma = t.lastIndexOf(",") > t.lastIndexOf(".");
    canonical = decimalIsComma ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  } else if (commas > 0) {
    canonical = /^\d{1,3}(?:,\d{3})+$/.test(t) ? t.replace(/,/g, "") : commas === 1 ? t.replace(",", ".") : "";
  } else if (dots > 1) {
    canonical = /^\d{1,3}(?:\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : "";
  } else canonical = t;
  if (!canonical) return undefined;
  const n = Number(canonical);
  return Number.isFinite(n) ? n : undefined;
}

function parseFirst(text: string): number | undefined {
  const m = PATTERN.exec(text);
  if (!m) return undefined;
  let value: number | undefined;
  if (m[1] !== undefined && m[2] !== undefined) {
    const mantissa = readToken(m[1]);
    value = mantissa === undefined ? undefined : mantissa * 10 ** Number(m[2]);
  } else if (m[3] !== undefined) {
    value = 10 ** Number(m[3]);
  } else if (m[4] !== undefined) {
    const den = Number(m[6]);
    value = den === 0 ? undefined : (Number(m[4]) + Number(m[5]) / den);
  } else if (m[7] !== undefined) {
    const num = readToken(m[7]);
    const den = Number(m[8]);
    value = num === undefined || den === 0 ? undefined : num / den;
  } else if (m[9] !== undefined) {
    const base = readToken(m[9]);
    value = base === undefined ? undefined : m[10] !== undefined ? base * 10 ** Number(m[10]) : base;
  }
  if (value === undefined || !Number.isFinite(value)) return undefined;
  // A sign counts at the start or after a space, bracket or "=" and the like, never inside a word or a range.
  const at = m.index;
  const sign = at > 0 ? text[at - 1] : "";
  const before = at > 1 ? text[at - 2]! : "";
  if ((sign === "-" || sign === "+") && (at === 1 || /[\s([{=≈:;,×*]/.test(before))) return sign === "-" ? -value : value;
  return value;
}

export function parseNumber(text: string): number | undefined {
  const t = text
    .replace(/[−‒–]/g, "-")
    .replace(/10([⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, s: string) => `10^${[...s].map((c) => SUPERSCRIPT[c] ?? "").join("")}`)
    .trim();
  const eq = Math.max(t.lastIndexOf("="), t.lastIndexOf("≈"));
  if (eq >= 0) {
    const after = parseFirst(t.slice(eq + 1));
    if (after !== undefined) return after;
  }
  return parseFirst(t);
}

/** Equal within a relative tolerance, or within a tiny absolute one for values near zero. */
export function numbersMatch(a: number, b: number, relTolerance: number): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (a === b) return true;
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= Math.max(relTolerance * scale, 1e-9);
}
