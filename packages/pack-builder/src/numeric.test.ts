import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { lastCodeNumber, numbersMatch, parseNumber, reconcileWithSandbox } from "./numeric";

describe("parseNumber: the forms people write", () => {
  it.each([
    // signs
    ["-4", -4], ["−4", -4], ["+4", 4], ["x = -7", -7], ["(−2.5) m", -2.5], 
    // thousands and decimal separators
    ["1,234", 1234], ["1,50,000", 150000], ["12,34,567.5", 1234567.5], ["₹1,00,000", 100000], ["1,234,567", 1234567], ["1,234.5", 1234.5], ["1.234,5", 1234.5], ["1.234.567", 1234567], ["1 234 567", 1234567],
    ["1 234", 1234], ["1'234", 1234], ["3,5", 3.5], ["0,25", 0.25], ["1.234", 1.234], ["1,2345", 1.2345], [".5", 0.5], ["-.5", -0.5], ["5.", 5],
    // units
    ["9.8 m/s^2", 9.8], ["9.8 m/s²", 9.8], ["120 km/h", 120], ["3.5 m/s", 3.5], ["about 7 apples", 7], ["$1,200", 1200],
    // fractions
    ["1/2", 0.5], ["-3/4", -0.75], ["1 1/2", 1.5], ["-1 1/2", -1.5], ["3/4 of a mile", 0.75],
    // scientific
    ["6.02e23", 6.02e23], ["1E5", 1e5], ["2.5e-3", 2.5e-3], ["3 × 10^8", 3e8], ["3x10^8", 3e8], ["-2.5 × 10^-3", -2.5e-3], ["3 × 10⁸", 3e8],
    ["3 × 10⁻³", 3e-3], ["1.5 * 10**3", 1500], ["10^-3", 1e-3], ["2^10", 1024], ["2**10", 1024], ["10^3", 1000], ["2^-1", 0.5], ["1.5^2", 2.25], ["x = 2^3", 8], ["3 100", 3100], ["3 · 10^{-2}", 0.03],
    // statements
    ["x = 7", 7], ["v1 = 7 m/s", 7], ["x ≈ 7.0", 7], ["7 = x", 7], ["2x = 14", 14], ["Answer: 42", 42],
    // percentages are read as written
    ["25%", 25], ["12.5 %", 12.5], ["-3%", -3], ["The rate is 0.5%", 0.5],
  ])("reads %j as %d", (text, expected) => {
    expect(parseNumber(text)).toBeCloseTo(expected, 9);
  });

  it.each(["3 10", "3 1000", "12 5", "x^2", "x2^3", "2^10 + 1", "2^1000000", "2x + 3", "x - 3", "x-5", "10-5", "3 - 4", "3 + 4", "2x", "3 x 4", "5 * 2", "", "none", "x = y", "1/0", "1.5/0", "1e999", "1 1/0", ".."])("finds no number in %j", (text) => {
    expect(parseNumber(text)).toBeUndefined();
  });
});

const group3 = (digits: string, sep: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
const unit = fc.constantFrom("", " m", " m/s", " km/h", " kg", "%", " apples", " m/s²", " °C");
const prefix = fc.constantFrom("", "x = ", "answer: ", "v1 = ", "≈ ");

describe("parseNumber: properties", () => {
  it("evaluates integer powers and never reads a power as its base", () => {
    fc.assert(fc.property(fc.integer({ min: 2, max: 20 }), fc.integer({ min: 2, max: 12 }), fc.constantFrom("^", "**", " ^ "), unit, (a, b, op, u) => {
      expect(parseNumber(`${a}${op}${b}${u}`)).toBe(a ** b);
    }), { numRuns: 300 });
  });

  it("reads digits after a space only as thousand groups of exactly three", () => {
    const digits = (n: number) => fc.stringMatching(new RegExp(`^[1-9][0-9]{${n - 1}}$`));
    fc.assert(fc.property(digits(1), fc.constantFrom(1, 2, 4, 5).chain(digits), (head, rest) => {
      expect(parseNumber(`${head} ${rest}`)).toBeUndefined();
    }), { numRuns: 200 });
    fc.assert(fc.property(digits(2), digits(3), (head, group) => {
      expect(parseNumber(`${head} ${group}`)).toBe(Number(head + group));
    }), { numRuns: 200 });
  });

  it("never throws and never returns NaN or Infinity, for any text", () => {
    fc.assert(fc.property(fc.string({ maxLength: 60 }), (text) => {
      const n = parseNumber(text);
      expect(n === undefined || Number.isFinite(n)).toBe(true);
    }), { numRuns: 500 });
    fc.assert(fc.property(fc.stringMatching(/^[-+0-9.,eE^×x/= %]{0,30}$/), (text) => {
      const n = parseNumber(text);
      expect(n === undefined || Number.isFinite(n)).toBe(true);
    }), { numRuns: 1000 });
  });

  it("reads back any finite number printed the way code prints it", () => {
    fc.assert(fc.property(fc.double({ noNaN: true, noDefaultInfinity: true }), unit, prefix, (n, u, p) => {
      const got = parseNumber(`${p}${String(n)}${u}`);
      expect(got).toBeDefined();
      expect(numbersMatch(got!, n, 1e-12)).toBe(true);
    }), { numRuns: 800 });
  });

  it("reads grouped integers with any separator, with a sign and a unit", () => {
    fc.assert(fc.property(fc.integer({ min: 1000, max: 999_999_999 }), fc.constantFrom(",", " ", "'", " "), fc.boolean(), unit, (n, sep, neg, u) => {
      const text = `${neg ? "-" : ""}${group3(String(n), sep)}${u}`;
      expect(parseNumber(text)).toBe(neg ? -n : n);
    }), { numRuns: 500 });
  });

  it("reads European and English grouping with a decimal part the same", () => {
    fc.assert(fc.property(fc.integer({ min: 1000, max: 99_999_999 }), fc.integer({ min: 1, max: 99 }), (whole, frac) => {
      const f = String(frac).padStart(2, "0");
      expect(parseNumber(`${group3(String(whole), ",")}.${f}`)).toBeCloseTo(Number(`${whole}.${f}`), 9);
      expect(parseNumber(`${group3(String(whole), ".")},${f}`)).toBeCloseTo(Number(`${whole}.${f}`), 9);
    }), { numRuns: 300 });
  });

  it("reads fractions, mixed numbers and scientific forms", () => {
    fc.assert(fc.property(fc.integer({ min: -999, max: 999 }), fc.integer({ min: 1, max: 999 }), (a, b) => {
      expect(parseNumber(`${a}/${b}`)).toBeCloseTo(a / b, 9);
      expect(parseNumber(`${a}/0`)).toBeUndefined();
    }), { numRuns: 300 });
    fc.assert(fc.property(fc.integer({ min: 1, max: 99 }), fc.integer({ min: 1, max: 9 }), fc.integer({ min: 2, max: 9 }), (w, a, b) => {
      expect(parseNumber(`${w} ${a}/${b}`)).toBeCloseTo(w + a / b, 9);
    }), { numRuns: 200 });
    fc.assert(fc.property(fc.integer({ min: 1, max: 9999 }), fc.integer({ min: -30, max: 30 }), fc.constantFrom(" × ", "x", " * ", "·"), (m, e, op) => {
      expect(numbersMatch(parseNumber(`${m / 100}${op}10^${e}`)!, (m / 100) * 10 ** e, 1e-12)).toBe(true);
      expect(numbersMatch(parseNumber(`${m / 100}e${e}`)!, Number(`${m / 100}e${e}`), 1e-12)).toBe(true);
    }), { numRuns: 300 });
  });

  it("agrees with code output: a computed value printed by code matches the key written for people", () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 1_000_000 }), fc.integer({ min: 0, max: 3 }), (n, d) => {
      const value = n / 10 ** d;
      const key = `${value.toLocaleString("en-US", { maximumFractionDigits: 3 })} m`;
      expect(numbersMatch(parseNumber(key)!, parseNumber(String(value))!, 1e-9)).toBe(true);
    }), { numRuns: 300 });
  });
});

describe("numbersMatch", () => {
  it("is symmetric and reflexive, and false for non-finite values", () => {
    fc.assert(fc.property(fc.double({ noNaN: true, noDefaultInfinity: true }), fc.double({ noNaN: true, noDefaultInfinity: true }), fc.double({ min: 0, max: 0.1, noNaN: true }), (a, b, tol) => {
      expect(numbersMatch(a, b, tol)).toBe(numbersMatch(b, a, tol));
      expect(numbersMatch(a, a, tol)).toBe(true);
    }), { numRuns: 300 });
    expect(numbersMatch(6.67e-11, 1e-12, 1e-3)).toBe(false);
    expect(numbersMatch(1.6e-19, 9.1e-31, 1e-3)).toBe(false);
    expect(numbersMatch(6.67e-11, 6.67e-11 * 1.0001, 1e-3)).toBe(true);
    expect(numbersMatch(NaN, NaN, 0.1)).toBe(false);
    expect(numbersMatch(Infinity, Infinity, 0.1)).toBe(false);
  });
});

describe("the code sandbox's number", () => {
  const ok = (output: string) => ({ output, outcome: "ok" });
  it("reads the last printed number of the last successful run", () => {
    expect(lastCodeNumber([ok("12\n"), ok("steps...\n3.5\n")])).toBe(3.5);
    expect(lastCodeNumber([ok("7"), { output: "Traceback", outcome: "error" }])).toBe(7);
    expect(lastCodeNumber([ok("done")])).toBeUndefined();
    expect(lastCodeNumber([])).toBeUndefined();
  });
  it("prefers the sandbox over the model's report and flags a disagreement", () => {
    expect(reconcileWithSandbox(5, 5.0000001)).toEqual({ value: 5.0000001, conflict: false });
    expect(reconcileWithSandbox(5, 6)).toEqual({ value: 6, conflict: true });
    expect(reconcileWithSandbox(undefined, 6)).toEqual({ value: undefined, conflict: false });
    expect(reconcileWithSandbox(5, undefined)).toEqual({ value: 5, conflict: false });
  });
});
