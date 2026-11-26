/**
 * The on-device model sometimes writes LaTeX with no dollar signs ("MAP = DBP + \frac{1}{3} \times \text{Pulse Pressure}"),
 * which a reader would see as raw backslashes. A text with LaTeX commands and no `$` at all has each run of formula-looking
 * words wrapped in `$...$`. A text that already uses `$` is left alone: the model knew the format there.
 */
const COMMAND = /\\[A-Za-z]+/;
/** Words that can sit inside a formula: a command, a symbol or operator, a number, one letter, a short capital abbreviation. */
const MATHY = /^(?:[A-Za-z]|[0-9.,]+|[=+\-*/^_()<>|!]+|[A-Z]{2,5}[0-9]*)$/;

/** Split on spaces, but not inside braces, so "\text{Pulse Pressure}" stays one word. */
function words(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of text) {
    if (ch === "{") depth += 1;
    if (ch === "}") depth = Math.max(0, depth - 1);
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

export function wrapBareLatex(text: string): string {
  if (text.includes("$") || !COMMAND.test(text)) return text;
  const tokens = words(text);
  const isMath = (w: string) => COMMAND.test(w) || MATHY.test(w.replace(/[.,;:?!]+$/, ""));
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    if (!isMath(tokens[i]!)) {
      out.push(tokens[i]!);
      i += 1;
      continue;
    }
    let j = i;
    while (j < tokens.length && isMath(tokens[j]!)) j += 1;
    const run = tokens.slice(i, j);
    if (run.some((w) => COMMAND.test(w))) {
      // Keep the sentence's own punctuation (a full stop, a comma) outside the formula.
      const last = run[run.length - 1]!;
      const trail = /[.,;:?!]+$/.exec(last)?.[0] ?? "";
      run[run.length - 1] = trail ? last.slice(0, -trail.length) : last;
      out.push(`$${run.join(" ")}$${trail}`);
    } else {
      out.push(...run);
    }
    i = j;
  }
  return out.join(" ");
}
