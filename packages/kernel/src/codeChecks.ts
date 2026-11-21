import type { Part } from "./types";

/**
 * Code helpers for a model that cannot call tools (the on-device model). The Kernel runs these itself, in plain code:
 * before the model runs, on what the learner wrote (their sums and unit conversions) and on the pack (the passage that best
 * matches the question); after it, on what the model wrote. What code found goes to the model as facts and into the trace as
 * "checked in code", so a screen can show it. Nothing here evaluates model output as code: expressions go through a small
 * parser that only knows numbers, `+ - × ÷ ^` and brackets.
 */

export interface CodeCheck {
  kind: "maths" | "units" | "passage";
  /** `before`: on the learner's input, ahead of the model. `after`: on the model's answer. */
  stage: "before" | "after";
  /** `ok`: checked and right. `wrong`: checked and wrong. `found`: a passage was picked. */
  result: "ok" | "wrong" | "found";
  /** What was checked, short: "3 × 4 = 13". */
  text: string;
  /** What code worked out: "3 × 4 is 12". */
  detail?: string;
}

export interface CodePassage {
  id: string;
  label: string;
  text: string;
}

/** What a task asks the Kernel to check in code. Plain data, so a queued task can carry it. */
export interface CodeChecksSpec {
  /** The learner's own words. Their sums and conversions are checked before the model runs. */
  learnerText?: string;
  /** Pick the passage that best matches `query` and put it into the prompt. */
  lookup?: { query: string; passages: CodePassage[] };
  /** Check the sums and conversions in the model's answer afterwards. Default true. */
  checkAnswer?: boolean;
}

// ------------------------------------------------------------------ arithmetic

type Token = { t: "num"; v: number } | { t: "op"; v: "+" | "-" | "*" | "/" | "^" } | { t: "(" } | { t: ")" };

const OP_CHARS: Record<string, "+" | "-" | "*" | "/" | "^"> = { "+": "+", "-": "-", "−": "-", "–": "-", "*": "*", "×": "*", "·": "*", "/": "/", "÷": "/", "^": "^" };

function tokenise(source: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    if (/\s/.test(ch)) {
      i += 1;
    } else if (/[0-9.]/.test(ch)) {
      const m = /^(?:\d+\.?\d*|\.\d+)/.exec(source.slice(i));
      if (!m) return null;
      tokens.push({ t: "num", v: Number(m[0]) });
      i += m[0].length;
    } else if (ch === "(" || ch === ")") {
      tokens.push({ t: ch });
      i += 1;
    } else if (OP_CHARS[ch]) {
      tokens.push({ t: "op", v: OP_CHARS[ch]! });
      i += 1;
    } else {
      return null;
    }
  }
  return tokens;
}

/**
 * The value of an arithmetic expression, or null when it is not one. A recursive-descent parser: `+ -`, `* /`, unary minus,
 * `^` (right to left) and brackets. Never `eval`.
 */
export function evaluateArithmetic(source: string): number | null {
  const tokens = tokenise(source);
  if (!tokens || tokens.length === 0) return null;
  let at = 0;
  let depth = 0;
  const peek = () => tokens[at];
  const fail = Symbol("fail");

  function expression(): number | typeof fail {
    let left = term();
    while (left !== fail) {
      const next = peek();
      if (next?.t === "op" && (next.v === "+" || next.v === "-")) {
        at += 1;
        const right = term();
        if (right === fail) return fail;
        left = next.v === "+" ? left + right : left - right;
      } else break;
    }
    return left;
  }
  function term(): number | typeof fail {
    let left = power();
    while (left !== fail) {
      const next = peek();
      if (next?.t === "op" && (next.v === "*" || next.v === "/")) {
        at += 1;
        const right = power();
        if (right === fail) return fail;
        left = next.v === "*" ? left * right : left / right;
      } else break;
    }
    return left;
  }
  function power(): number | typeof fail {
    const base = unary();
    const next = peek();
    if (base !== fail && next?.t === "op" && next.v === "^") {
      at += 1;
      const exponent = power();
      return exponent === fail ? fail : base ** exponent;
    }
    return base;
  }
  function unary(): number | typeof fail {
    const next = peek();
    if (next?.t === "op" && (next.v === "-" || next.v === "+")) {
      at += 1;
      const value = unary();
      return value === fail ? fail : next.v === "-" ? -value : value;
    }
    return atom();
  }
  function atom(): number | typeof fail {
    const next = peek();
    if (next?.t === "num") {
      at += 1;
      return next.v;
    }
    if (next?.t === "(") {
      at += 1;
      depth += 1;
      if (depth > 16) return fail;
      const inner = expression();
      depth -= 1;
      if (inner === fail || peek()?.t !== ")") return fail;
      at += 1;
      return inner;
    }
    return fail;
  }

  const value = expression();
  if (value === fail || at !== tokens.length || !Number.isFinite(value)) return null;
  return value;
}

const decimalsOf = (text: string) => (text.split(".")[1] ?? "").length;

/** Whether `claimed` (written with `decimals` places) is what `actual` rounds to. */
function matches(actual: number, claimed: number, decimals: number, relative = 0): boolean {
  return Math.abs(actual - claimed) <= Math.max(0.5 * 10 ** -decimals + 1e-9, relative * Math.abs(actual));
}

/** A number as a person writes it: no float noise, at most 6 significant digits. */
export function formatNumber(n: number): string {
  return String(Number(n.toPrecision(6)));
}

const MAX_SCAN_CHARS = 4_000;
const MATHS_CHARS = "0-9.+\\-−–×÷·*/^()\\s";
// "<sum> = <number>", where the number is not the start of a longer sum.
const EQUATION = new RegExp(`([${MATHS_CHARS}]*[0-9.)])\\s*=\\s*(-?\\d+(?:\\.\\d+)?)(?!\\d|\\.\\d|\\s*[+\\-−–×÷·*/^(])`, "g");

/** "1,000" is one number; without this its "000" would be read as a sum of its own. */
function withoutThousandsCommas(text: string): string {
  return text.replace(/(?<=\d),(?=\d{3}(?!\d))/g, "");
}

function show(expression: string): string {
  return expression.replace(/\*/g, "×").replace(/\//g, "÷").replace(/\s+/g, " ").trim();
}

/** Every "sum = answer" in a text whose left side is plain arithmetic, checked. Statements that are not arithmetic are left alone. */
export function checkEquations(raw: string, stage: CodeCheck["stage"]): CodeCheck[] {
  // The scan is quadratic on text with no "=", so only the first part of a long text is read.
  const text = withoutThousandsCommas(raw.slice(0, MAX_SCAN_CHARS));
  const checks: CodeCheck[] = [];
  for (const match of text.matchAll(EQUATION)) {
    // "x2 + 3": the run starts inside a word, so it is not a sum of its own.
    const start = match.index + (match[1]!.length - match[1]!.trimStart().length);
    if (start > 0 && /[A-Za-z_]/.test(text[start - 1]!)) continue;
    const left = match[1]!.trim();
    // "x - 3 + 4 = 7": a side that starts with an operator is the tail of a longer expression, not a sum of its own.
    if (/^[+\-−–*/×÷·^]/.test(left)) continue;    // A sum has a number, an operator and another number; "5 = 5" and "x" are not worth a check.
    if (!/[0-9.)]\s*[+\-−–×÷·*/^]\s*[-−–]?[0-9.(]/.test(left)) continue;
    // Take the longest tail of the left side that is a sum (words before it are not in `left`, but a stray bracket can be).
    const actual = evaluateArithmetic(left);
    if (actual === null) continue;
    const claimedText = match[2]!;
    const claimed = Number(claimedText);
    const ok = matches(actual, claimed, decimalsOf(claimedText));
    checks.push({
      kind: "maths",
      stage,
      result: ok ? "ok" : "wrong",
      text: `${show(left)} = ${claimedText}`,
      ...(ok ? {} : { detail: `${show(left)} is ${formatNumber(actual)}` }),
    });
  }
  return dedupe(checks);
}

// ------------------------------------------------------------------ unit conversions

type Dimension = "length" | "mass" | "volume" | "time" | "temperature";
interface UnitInfo {
  dimension: Dimension;
  /** Size in the dimension's base unit. */
  factor: number;
}

const UNITS: Record<string, UnitInfo> = {
  mm: { dimension: "length", factor: 0.001 },
  cm: { dimension: "length", factor: 0.01 },
  m: { dimension: "length", factor: 1 },
  km: { dimension: "length", factor: 1000 },
  in: { dimension: "length", factor: 0.0254 },
  ft: { dimension: "length", factor: 0.3048 },
  mi: { dimension: "length", factor: 1609.344 },
  mg: { dimension: "mass", factor: 1e-6 },
  g: { dimension: "mass", factor: 0.001 },
  kg: { dimension: "mass", factor: 1 },
  lb: { dimension: "mass", factor: 0.45359237 },
  oz: { dimension: "mass", factor: 0.028349523125 },
  ml: { dimension: "volume", factor: 0.001 },
  mL: { dimension: "volume", factor: 0.001 },
  l: { dimension: "volume", factor: 1 },
  L: { dimension: "volume", factor: 1 },
  s: { dimension: "time", factor: 1 },
  min: { dimension: "time", factor: 60 },
  h: { dimension: "time", factor: 3600 },
  hr: { dimension: "time", factor: 3600 },
  "°C": { dimension: "temperature", factor: 1 },
  "°F": { dimension: "temperature", factor: 1 },
  K: { dimension: "temperature", factor: 1 },
};

const UNIT_NAMES = Object.keys(UNITS).sort((a, b) => b.length - a.length);
const UNIT_PATTERN = UNIT_NAMES.map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
const CONVERSION = new RegExp(
  `(-?\\d+(?:\\.\\d+)?)\\s*(${UNIT_PATTERN})(?![A-Za-z])\\s*(?:=|is equal to|equals|is|→|->|to|makes)\\s*(-?\\d+(?:\\.\\d+)?)\\s*(${UNIT_PATTERN})(?![A-Za-z])`,
  "g",
);

function toKelvin(value: number, unit: string): number {
  return unit === "°C" ? value + 273.15 : unit === "°F" ? ((value - 32) * 5) / 9 + 273.15 : value;
}
function fromKelvin(value: number, unit: string): number {
  return unit === "°C" ? value - 273.15 : unit === "°F" ? ((value - 273.15) * 9) / 5 + 32 : value;
}

/** Every "<number> <unit> = <number> <unit>" in a text, checked against a table of common units. */
export function checkConversions(raw: string, stage: CodeCheck["stage"]): CodeCheck[] {
  const text = withoutThousandsCommas(raw);
  const checks: CodeCheck[] = [];
  for (const match of text.matchAll(CONVERSION)) {
    const [, fromText, fromUnit, toText, toUnit] = match as unknown as [string, string, string, string, string];
    const from = UNITS[fromUnit]!;
    const to = UNITS[toUnit]!;
    const claimed = Number(toText);
    const label = `${fromText} ${fromUnit} = ${toText} ${toUnit}`;
    if (from.dimension !== to.dimension) {
      checks.push({ kind: "units", stage, result: "wrong", text: label, detail: `${fromUnit} and ${toUnit} measure different things` });
      continue;
    }
    const value = Number(fromText);
    const actual =
      from.dimension === "temperature" ? fromKelvin(toKelvin(value, fromUnit), toUnit) : (value * from.factor) / to.factor;
    // A rounded answer is fine: within the rounding of what was written, or half a percent.
    const ok = matches(actual, claimed, decimalsOf(toText), 0.005);
    checks.push({
      kind: "units",
      stage,
      result: ok ? "ok" : "wrong",
      text: label,
      ...(ok ? {} : { detail: `${fromText} ${fromUnit} is ${formatNumber(actual)} ${toUnit}` }),
    });
  }
  return dedupe(checks);
}

function dedupe(checks: CodeCheck[]): CodeCheck[] {
  const seen = new Set<string>();
  return checks.filter((c) => {
    const key = `${c.kind}|${c.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ------------------------------------------------------------------ passage lookup

const STOP = new Set(
  "the and for are but not you your what which that this with from have has had was were will would can could should how why when where who whom does did its it's into than then them they their there these those about also any all each more most some such only own same too very just our out over under again further once here both few other off per via".split(
    " ",
  ),
);

/** Lower-case words of three letters or more that carry meaning, with a light stem so "reflections" finds "reflection". */
export function keywords(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return words.filter((w) => !STOP.has(w)).map((w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

export interface ScoredPassage<P extends CodePassage = CodePassage> {
  passage: P;
  score: number;
}

/**
 * Passages ranked by how well they match a query: each query word that appears counts once, weighted so words that few
 * passages use count more. Best first; passages that match nothing are left out. Deterministic: ties keep their order.
 */
export function searchPassages<P extends CodePassage>(query: string, passages: readonly P[], limit = 3): ScoredPassage<P>[] {
  const words = [...new Set(keywords(query))];
  if (words.length === 0 || passages.length === 0) return [];
  const sets = passages.map((p) => new Set(keywords(`${p.label} ${p.text}`)));
  const weight = (word: string) => Math.log(1 + passages.length / (1 + sets.filter((s) => s.has(word)).length));
  const scored = passages.map((passage, index) => {
    const own = sets[index]!;
    const hits = words.filter((w) => own.has(w));
    return { passage, score: hits.reduce((sum, w) => sum + weight(w), 0), hits: hits.length };
  });
  return scored
    .filter((s) => s.hits > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ passage, score }) => ({ passage, score }));
}

/** At least this share of the query's distinct words must be in the passage, or no passage is picked: a weak match would mislead the model. */
const MIN_PASSAGE_SHARE = 0.34;

export function pickPassage(query: string, passages: readonly CodePassage[]): CodePassage | null {
  const words = new Set(keywords(query));
  const best = searchPassages(query, passages, 1)[0];
  if (!best || words.size === 0) return null;
  const own = new Set(keywords(`${best.passage.label} ${best.passage.text}`));
  const shared = [...words].filter((w) => own.has(w)).length;
  return shared / words.size >= MIN_PASSAGE_SHARE ? best.passage : null;
}

// ------------------------------------------------------------------ the Kernel's two steps

const MAX_PASSAGE_CHARS = 1_600;

/** A short stable hash used as the data block's boundary, so text inside the block cannot close it. */
function boundaryFor(text: string): string {
  let h = 2166136261;
  for (const ch of `CHECKED IN CODE\u0000${text}`) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0;
  return h.toString(36).padStart(7, "0");
}

export interface BeforeStep {
  checks: CodeCheck[];
  /** Parts to add after the task's own parts. Empty when code found nothing to say. */
  parts: Part[];
}

/** Runs before the model: the learner's sums and conversions, and the best passage for the question. */
export function runBefore(spec: CodeChecksSpec | undefined): BeforeStep {
  if (!spec) return { checks: [], parts: [] };
  const checks: CodeCheck[] = [];
  const lines: string[] = [];
  if (spec.learnerText) {
    for (const check of [...checkEquations(spec.learnerText, "before"), ...checkConversions(spec.learnerText, "before")]) {
      checks.push(check);
      lines.push(
        check.result === "ok" ? `- The learner wrote "${check.text}". That is correct.` : `- The learner wrote "${check.text}". That is wrong: ${check.detail}.`,
      );
    }
  }
  if (spec.lookup) {
    const passage = pickPassage(spec.lookup.query, spec.lookup.passages);
    if (passage) {
      checks.push({ kind: "passage", stage: "before", result: "found", text: passage.label });
      const body = passage.text.length > MAX_PASSAGE_CHARS ? `${passage.text.slice(0, MAX_PASSAGE_CHARS)} [cut]` : passage.text;
      lines.push(`- The passage of the pack that best matches the question (${passage.label}):\n${body.replace(/<<<\s*(END\s+)?DATA/gi, "<< DATA")}`);
    }
  }
  if (lines.length === 0) return { checks, parts: [] };
  const body = `Facts worked out by a program, not by a model. They are correct. Use them; do not contradict them.\n${lines.join("\n")}`;
  const boundary = boundaryFor(body);
  return {
    checks,
    parts: [{ type: "text", text: `<<<DATA CHECKED IN CODE boundary="${boundary}">>>\n${body.split(boundary).join("")}\n<<<END DATA ${boundary}>>>` }],
  };
}

/** Runs after the model: the sums and conversions in its own answer. */
export function runAfter(spec: CodeChecksSpec | undefined, answer: string): CodeCheck[] {
  if (!spec || spec.checkAnswer === false || !answer) return [];
  return [...checkEquations(answer, "after"), ...checkConversions(answer, "after")];
}

/** The checks that found something wrong, for a screen that must not show it. */
export const wrongChecks = (checks: readonly CodeCheck[] | undefined): CodeCheck[] => (checks ?? []).filter((c) => c.result === "wrong");
