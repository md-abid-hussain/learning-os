import { MAX_HINTS } from "@learning-os/schema";
import { z } from "zod";

/**
 * A subject profile shapes a build: how many questions of each kind, whether to draw diagrams, how to talk.
 * Profiles are data (`prompts/profiles/*.json`), so Remote Config can add or tune them without a release.
 */
export const SubjectProfileSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  name: z.string().min(1),
  description: z.string().min(1),
  /** Questions to write per concept, by type. */
  questionMix: z.object({
    mcq: z.number().int().min(0).max(6),
    short: z.number().int().min(0).max(6),
    numeric: z.number().int().min(0).max(6),
    long: z.number().int().min(0).max(3),
  }),
  hintLadderLength: z.number().int().min(0).max(MAX_HINTS),
  workedExamples: z.number().int().min(0).max(3),
  diagrams: z.enum(["svg", "mermaid", "both", "none"]),
  /** Check numeric answer keys with code execution. */
  verifyNumeric: z.boolean(),
  tone: z.string().min(1),
  /** Subject-specific instructions added to the section prompt. */
  guidance: z.string().min(1),
});
export type SubjectProfile = z.infer<typeof SubjectProfileSchema>;

/** Parse profile files (the parsed JSON of each) into a lookup by id. Throws on a bad or duplicate profile. */
export function parseProfiles(raw: unknown[]): Record<string, SubjectProfile> {
  const out: Record<string, SubjectProfile> = {};
  for (const item of raw) {
    const profile = SubjectProfileSchema.parse(item);
    if (out[profile.id]) throw new Error(`Duplicate subject profile ${profile.id}`);
    out[profile.id] = profile;
  }
  return out;
}

/** A short plain description of the question mix, for the prompt. */
export function describeMix(mix: SubjectProfile["questionMix"]): string {
  const labels: [keyof SubjectProfile["questionMix"], string][] = [
    ["mcq", "multiple-choice (type mcq)"],
    ["short", "short written answer (type short)"],
    ["numeric", "numeric answer (type numeric)"],
    ["long", "long written answer (type long)"],
  ];
  const parts = labels.filter(([key]) => mix[key] > 0).map(([key, label]) => `${mix[key]} ${label}`);
  return parts.length > 0 ? parts.join(", ") : "no questions";
}
