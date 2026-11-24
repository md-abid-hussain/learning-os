/**
 * The cost model behind "estimated cloud cost avoided". It is an estimate, not a bill, and this file is the one place
 * the assumption is written down: the screen reads `COST_ASSUMPTION` so what it says is what is calculated.
 *
 * Baseline: every task that ran on the device is priced as if it had run on a fast cloud model at an assumed list price.
 * Token counts come from the Kernel's own estimate of each run (the on-device model reports none), so the figure is
 * approximate by construction. Tasks that did use the cloud are not priced here: this is only what the device kept off it.
 */

/** Assumed list price, US dollars per million tokens, for a fast cloud model (standard tier, text). Change it here only. */
export const ASSUMED_PRICE_PER_MILLION = { input: 0.3, output: 2.5 } as const;

export const COST_ASSUMPTION =
  "Estimate: each task that ran on a device is priced as if it had run on a fast cloud model at an assumed list price of " +
  `$${ASSUMED_PRICE_PER_MILLION.input.toFixed(2)} per million input tokens and $${ASSUMED_PRICE_PER_MILLION.output.toFixed(2)} per million output tokens. ` +
  "Token counts are the Kernel's estimates. This is not a bill.";

/** What one run would have cost in the cloud under the assumption, in millionths of a dollar (an integer, so sums stay exact). */
export function costAvoidedMicros(inTokens: number, outTokens: number): number {
  // Dollars per million tokens is the same number as millionths of a dollar per token.
  const micros = Math.max(0, inTokens) * ASSUMED_PRICE_PER_MILLION.input + Math.max(0, outTokens) * ASSUMED_PRICE_PER_MILLION.output;
  return Math.round(micros);
}

/** "$0.04", "less than $0.01" for a positive amount that rounds to nothing, or "$0.00". */
export function formatMicros(micros: number): string {
  if (micros <= 0) return "$0.00";
  if (micros < 5_000) return "less than $0.01";
  return `$${(micros / 1_000_000).toFixed(2)}`;
}
