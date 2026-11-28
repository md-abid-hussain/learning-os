import type { Kernel, RunTarget, Task } from "@learning-os/kernel";
import type { Passage } from "@learning-os/schema";
import { z } from "zod";
import summary from "../../../../prompts/tutor/page-summary.json";
import { COMMON, PromptFileSchema, clip, dataPart, renderTemplate } from "../../../app/src/kernel/tutor/tutorPrompts";
import { withPrivacy } from "../runtime";

const SUMMARY = PromptFileSchema.extend({ template: z.string().min(1), scopes: z.object({ page: z.string(), part: z.string(), parts: z.string() }) }).parse(summary);

/**
 * The most page text one summary call carries: about 4,000 tokens, so the instructions and the text stay inside the
 * on-device model's 6,000-token input budget with room to spare. A longer page is summarised in parts, then the parts.
 */
export const GROUP_CHARS = 16_000;
/** Bullet points per summary. */
const POINTS = 6;
/** A page needs at most this many rounds (120,000 characters of capture make about 8 parts, then one combining call). */
const MAX_ROUNDS = 4;

export type SummaryScope = keyof typeof SUMMARY.scopes;

/** One summary call. The page text travels as data, never in the instructions; the title is not sent (untrusted). */
export function summaryTask(text: string, scope: SummaryScope): Task {
  const label = scope === "parts" ? "SUMMARIES" : "PAGE";
  return {
    kind: "explain",
    system: `${COMMON.system}\n\n${SUMMARY.system}`,
    parts: [{ type: "text", text: renderTemplate(SUMMARY.template, { label, scope: SUMMARY.scopes[scope], points: POINTS }) }, dataPart(label, clip(text, GROUP_CHARS))],
    maxOutputTokens: SUMMARY.maxOutputTokens ?? 400,
    // In the cloud, thinking counts against the limit: without these a long page ends in MAX_TOKENS before the first word.
    thinking: "low",
    cloudMaxOutputTokens: 4_096,
  };
}

/** Consecutive texts packed into groups of at most `max` characters (a longer single text is a group of its own, and is cut). */
export function groupTexts(texts: readonly string[], max = GROUP_CHARS): string[] {
  const groups: string[] = [];
  let current = "";
  for (const raw of texts) {
    const text = raw.trim();
    if (!text) continue;
    const next = current ? `${current}\n\n${text}` : text;
    if (next.length <= max) current = next;
    else {
      if (current) groups.push(current);
      current = text;
    }
  }
  if (current) groups.push(current);
  return groups;
}

export interface PageSummary {
  text: string;
  /** Where the calls ran: "cloud" if any of them did. */
  target: RunTarget;
  /** Wall-clock time of the whole summary, every call included. */
  ms: number;
  /** How many model calls it took. */
  calls: number;
}

export class SummaryOfflineError extends Error {
  constructor() {
    super("You're offline, so this is waiting. Try again when you're back online.");
  }
}

export type SummaryStep = { done: number; of: number; combining: boolean };

/**
 * "Summarize this page": the whole page in one call when it fits, otherwise each group of passages and then the summaries
 * (again in groups, until one call holds them all). Device-only unless the learner chose the cloud for this request.
 */
export async function summarizePage(
  kernel: Kernel,
  passages: readonly Pick<Passage, "text">[],
  opts: { cloud: boolean; signal?: AbortSignal; onStep?: (step: SummaryStep) => void; now?: () => number },
): Promise<PageSummary> {
  const now = opts.now ?? (() => performance.now());
  const start = now();
  let calls = 0;
  let target: RunTarget = "device";
  const once = async (text: string, scope: SummaryScope): Promise<string> => {
    const result = await kernel.run({ ...withPrivacy(summaryTask(text, scope), opts.cloud), signal: opts.signal });
    if (result.status === "queued") throw new SummaryOfflineError();
    calls++;
    if (result.trace.target === "cloud") target = "cloud";
    return result.text.trim();
  };

  let groups = groupTexts(passages.map((p) => p.text));
  if (groups.length === 0) throw new Error("This page has no text to summarise.");
  if (groups.length === 1) {
    opts.onStep?.({ done: 0, of: 1, combining: false });
    return { text: await once(groups[0]!, "page"), target, ms: now() - start, calls };
  }
  let scope: SummaryScope = "part";
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const out: string[] = [];
    for (const [i, group] of groups.entries()) {
      opts.onStep?.({ done: i, of: groups.length, combining: scope === "parts" });
      out.push(await once(group, scope));
    }
    groups = groupTexts(out);
    scope = "parts";
    if (groups.length === 1) {
      opts.onStep?.({ done: 0, of: 1, combining: true });
      return { text: await once(groups[0]!, "parts"), target, ms: now() - start, calls };
    }
  }
  // Not reached for a capture (it is capped), but never loop for ever: combine what fits.
  return { text: await once(groups[0]!, "parts"), target, ms: now() - start, calls };
}

/** The route chip: "On device, 2.1 s" or "In the cloud, 3.4 s". */
export const routeLabel = (s: Pick<PageSummary, "target" | "ms">): string => `${s.target === "device" ? "On device" : "In the cloud"}, ${(s.ms / 1000).toFixed(1)} s`;
