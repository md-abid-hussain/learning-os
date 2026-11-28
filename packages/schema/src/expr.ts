/**
 * A safe maths expression parser for `plot` blocks. A small recursive-descent parser over a fixed grammar: numbers, the
 * variable `x`, the constants `pi` and `e`, `+ - * / ^`, parentheses, unary minus, and a whitelist of one-argument
 * functions. There is no `eval`, no property access, no identifiers beyond the whitelist, so a model-written expression
 * can only compute a number.
 */

export type Expr =
  | { t: "num"; v: number }
  | { t: "x" }
  | { t: "neg"; a: Expr }
  | { t: "bin"; op: "+" | "-" | "*" | "/" | "^"; a: Expr; b: Expr }
  | { t: "fn"; name: string; a: Expr };

export const EXPR_FUNCTIONS: Record<string, (n: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  // The unit step (Heaviside, Macaulay brackets): 0 before 0 and 1 from 0 on, so a shear force or bending moment that changes
  // at a load can be written as one expression, for example 10 - 20*step(x - 2).
  step: (n: number) => (n >= 0 ? 1 : 0),
};
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

export const EXPR_MAX_LENGTH = 120;
const MAX_DEPTH = 24;

export class ExprError extends Error {}

export function parseExpr(source: string): Expr {
  if (source.length > EXPR_MAX_LENGTH) throw new ExprError("expression too long");
  let i = 0;
  const peek = () => source[i];
  const skip = () => {
    while (i < source.length && source[i] === " ") i++;
  };
  const fail = (why: string): never => {
    throw new ExprError(why);
  };

  function sum(depth: number): Expr {
    if (depth > MAX_DEPTH) fail("too deeply nested");
    let left = product(depth);
    for (;;) {
      skip();
      const c = peek();
      if (c !== "+" && c !== "-") return left;
      i++;
      left = { t: "bin", op: c, a: left, b: product(depth) };
    }
  }
  function product(depth: number): Expr {
    let left = unary(depth);
    for (;;) {
      skip();
      const c = peek();
      if (c === "*" || c === "/") {
        i++;
        left = { t: "bin", op: c, a: left, b: unary(depth) };
      } else if (c !== undefined && (c === "(" || /[a-z0-9.]/.test(c))) {
        // implicit multiplication: 2x, 2(x+1), x sin(x)
        left = { t: "bin", op: "*", a: left, b: unary(depth) };
      } else return left;
    }
  }
  function unary(depth: number): Expr {
    skip();
    if (peek() === "-") {
      i++;
      return { t: "neg", a: unary(depth + 1) };
    }
    if (peek() === "+") {
      i++;
      return unary(depth + 1);
    }
    return power(depth);
  }
  function power(depth: number): Expr {
    const base = atom(depth);
    skip();
    if (peek() === "^") {
      i++;
      // right-associative; the exponent may be negative
      return { t: "bin", op: "^", a: base, b: unary(depth + 1) };
    }
    return base;
  }
  function atom(depth: number): Expr {
    skip();
    const c = peek();
    if (c === undefined) return fail("unexpected end");
    if (c === "(") {
      i++;
      const inner = sum(depth + 1);
      skip();
      if (peek() !== ")") fail("missing )");
      i++;
      return inner;
    }
    if (/[0-9.]/.test(c)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/.exec(source.slice(i).replace(/^(\d+\.?\d*|\.\d+)e(?![+-]?\d)/, "$1 e"));
      if (!m) return fail("bad number");
      i += m[0].length;
      const v = Number(m[0]);
      if (!Number.isFinite(v)) fail("bad number");
      return { t: "num", v };
    }
    if (/[a-z]/.test(c)) {
      const m = /^[a-z]+/.exec(source.slice(i));
      const name = m![0];
      i += name.length;
      if (name === "x") return { t: "x" };
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, name)) return { t: "num", v: CONSTANTS[name]! };
      if (Object.prototype.hasOwnProperty.call(EXPR_FUNCTIONS, name)) {
        skip();
        if (peek() !== "(") return fail(`${name} needs ( )`);
        i++;
        const arg = sum(depth + 1);
        skip();
        if (peek() !== ")") fail("missing )");
        i++;
        return { t: "fn", name, a: arg };
      }
      return fail(`unknown name ${name}`);
    }
    return fail(`unexpected ${c}`);
  }

  const out = sum(0);
  skip();
  if (i < source.length) fail(`unexpected ${source[i]}`);
  return out;
}

export function evalExpr(e: Expr, x: number): number {
  switch (e.t) {
    case "num":
      return e.v;
    case "x":
      return x;
    case "neg":
      return -evalExpr(e.a, x);
    case "fn":
      return EXPR_FUNCTIONS[e.name]!(evalExpr(e.a, x));
    case "bin": {
      const a = evalExpr(e.a, x);
      const b = evalExpr(e.b, x);
      return e.op === "+" ? a + b : e.op === "-" ? a - b : e.op === "*" ? a * b : e.op === "/" ? a / b : a ** b;
    }
  }
}

/** Number of samples used to check an expression over its domain. */
export const PLOT_SAMPLES = 64;

/** Parse and sample over [min, max]: ok only when it parses and every sample is a finite number. */
export function checkExprOverDomain(source: string, min: number, max: number): { ok: true } | { ok: false; reason: string } {
  let tree: Expr;
  try {
    tree = parseExpr(source);
  } catch (e) {
    return { ok: false, reason: e instanceof ExprError ? e.message : "cannot parse" };
  }
  for (let k = 0; k <= PLOT_SAMPLES; k++) {
    const x = min + ((max - min) * k) / PLOT_SAMPLES;
    if (!Number.isFinite(evalExpr(tree, x))) return { ok: false, reason: `not finite at x = ${Number(x.toPrecision(4))}` };
  }
  return { ok: true };
}
