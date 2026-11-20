import type { Env, GenerateRequest, GenerateResult, ModelAdapter } from "./types";

/** Test helpers: a scripted model adapter and a ready-to-use environment. Not used by the app. */

export const testEnv = (over: Partial<Env> = {}): Env => ({
  platform: "web",
  online: true,
  device: "ready",
  deviceSpeed: "fast",
  policyDeviceOnly: false,
  cloudBudgetExhausted: false,
  ...over,
});

/** What a fake model does for one call: answer with text, answer with a full result, or fail. */
export type FakeReply = string | (Partial<GenerateResult> & { text?: string }) | Error;

export interface FakeAdapter extends ModelAdapter {
  /** Every request received, in order. */
  calls: GenerateRequest[];
}

/**
 * A model adapter that answers from a function. The function sees the request and the 0-based call number,
 * and may be async (use a gate to hold calls open and measure concurrency).
 */
export function createFakeAdapter(
  reply: (req: GenerateRequest, call: number) => FakeReply | Promise<FakeReply>,
  source: GenerateResult["source"] = "cloud",
): FakeAdapter {
  const calls: GenerateRequest[] = [];
  return {
    calls,
    async generate(req, onChunk) {
      const call = calls.length;
      calls.push(req);
      const out = await reply(req, call);
      if (out instanceof Error) throw out;
      const result = typeof out === "string" ? { text: out } : out;
      const text = result.text ?? "";
      if (text) onChunk?.(text);
      return { source, ...result, text };
    },
  };
}

/** An error shaped like an HTTP failure from the SDK. */
export function httpError(status: number, message = `HTTP ${status}`): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}
