/**
 * Read a number out of an answer written for people: "3.5 m/s", "1,200", "−4", "3 × 10^8", "6.02e23", "1/2".
 * Returns undefined when there is no number to read. Units are ignored.
 */
export function parseNumber(text: string): number | undefined {
  const t = text
    .replace(/[−‒–]/g, "-")
    .replace(/ | /g, " ")
    .trim();
  // a × 10^b, a x 10^b, a * 10^b, a·10^b
  const sci = /(-?\d+(?:[.,]\d+)?)\s*[×x*·]\s*10\s*(?:\^|\*\*)\s*\{?\s*(-?\d+)\s*\}?/i.exec(t);
  if (sci) return Number(sci[1]!.replace(",", ".")) * 10 ** Number(sci[2]);
  const frac = /(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/.exec(t);
  if (frac && Number(frac[2]) !== 0) return Number(frac[1]) / Number(frac[2]);
  // A decimal comma: "3,5" or "0,25". Thousands groups are always exactly three digits, so these are not them.
  const comma = /(?<![\d,])-?\d+,\d{1,2}(?![\d,])/.exec(t);
  if (comma) return Number(comma[0].replace(",", "."));
  // 1,234.5 or 1,234 (thousands separators), or a plain decimal, optionally with an exponent
  const plain = /-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:e[+-]?\d+)?/i.exec(t);
  if (plain) {
    const n = Number(plain[0].replace(/,/g, ""));
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/** Equal within a relative tolerance, or within a tiny absolute one for values near zero. */
export function numbersMatch(a: number, b: number, relTolerance: number): boolean {
  if (a === b) return true;
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= Math.max(relTolerance * scale, 1e-9);
}
