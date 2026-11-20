import type { Part, Platform, Turn } from "./types";

/** Hard input limits of the on-device model, from the Firebase AI Logic hybrid docs. */
export const ON_DEVICE_TOKEN_LIMIT: Record<Platform, number> = { web: 9216, android: 4000 };

/** What the Kernel allows itself, leaving room for the system prompt and the answer. */
export const ON_DEVICE_INPUT_BUDGET: Record<Platform, number> = { web: 6000, android: 3000 };

/** Target for the first on-device word on a capable device, once the model is warm. */
export const FIRST_TOKEN_TARGET_MS = 3000;

/** The UI shows a status message within this time, before any word arrives. */
export const STATUS_MESSAGE_TARGET_MS = 400;

/** A device slower than this sends interactive work to the cloud when it can. */
export const SLOW_DEVICE_FIRST_TOKEN_MS = 5000;

export function classifyDeviceSpeed(firstTokenMs: number): "fast" | "slow" {
  return firstTokenMs > SLOW_DEVICE_FIRST_TOKEN_MS ? "slow" : "fast";
}

/** Rough token cost of one image part for routing purposes. */
export const IMAGE_TOKENS_EST = 300;

/** About four characters per token, as the Gemini docs describe. */
export function estimateTextTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Size in bytes of a base64 string. */
function base64Bytes(base64: string): number {
  return Math.floor((base64.length * 3) / 4);
}

/** Rough token cost of one part, for routing and budgets only (not billing). */
export function estimatePartTokens(part: Part): number {
  switch (part.type) {
    case "text":
      return estimateTextTokens(part.text);
    case "image":
      return IMAGE_TOKENS_EST;
    case "file":
      // A PDF page is about 258 tokens and about 50 KB; audio is 32 tokens a second at about 16 KB a second.
      return Math.ceil(base64Bytes(part.base64) / (part.mimeType === "application/pdf" ? 200 : 500));
    case "functionCall":
      return estimateTextTokens(JSON.stringify(part.args)) + 8;
    case "functionResponse":
      return estimateTextTokens(JSON.stringify(part.response)) + 8;
  }
}

export function estimateTokens(parts: Part[], system = "", history: Turn[] = []): number {
  let total = estimateTextTokens(system);
  for (const part of parts) total += estimatePartTokens(part);
  for (const turn of history) for (const part of turn.parts) total += estimatePartTokens(part);
  return total;
}
