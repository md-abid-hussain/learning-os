import { ANSWER_CHECKING, AnswerCheckingSchema, SubjectProfileSchema, type AnswerChecking, type SubjectProfile } from "@learning-os/schema";

export { SubjectProfileSchema, AnswerCheckingSchema, ANSWER_CHECKING, type SubjectProfile, type AnswerChecking };

/** The profile used when nothing else fits, and the one detection falls back to. */
export const DEFAULT_PROFILE_ID = "general";

/** What a picker needs to list a profile. */
export interface ProfileSummary {
  id: string;
  name: string;
  description: string;
}

/** A simple list API for pickers (the New pack screen): every profile, general last, the rest by name. */
export function listProfiles(profiles: Record<string, SubjectProfile> | SubjectProfile[]): ProfileSummary[] {
  const all = Array.isArray(profiles) ? profiles : Object.values(profiles);
  return all
    .map(({ id, name, description }) => ({ id, name, description }))
    .sort((a, b) => Number(a.id === DEFAULT_PROFILE_ID) - Number(b.id === DEFAULT_PROFILE_ID) || a.name.localeCompare(b.name));
}

/** The profile with this id, or the default one, or the first. Throws only when there are none. */
export function profileById(profiles: Record<string, SubjectProfile>, id: string | undefined): SubjectProfile {
  const found = (id ? profiles[id] : undefined) ?? profiles[DEFAULT_PROFILE_ID] ?? Object.values(profiles)[0];
  if (!found) throw new Error("No subject profiles are loaded.");
  return found;
}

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

const ANSWER_STYLE_TEXT: Record<AnswerChecking, string> = {
  exact: "Answers are matched exactly, so give each short question one canonical answer (a word, a form or a short phrase) and no alternatives inside the answer.",
  numeric: "Numeric answers are compared as numbers within a tolerance, so give the number first, then its unit, and make sure only one value is correct.",
  rubric: "Written answers are marked against a rubric, so give one criterion per point a good answer must make.",
  code: "Answers are code or the output of code, so give the exact expected output or the complete code, and state the input and the language.",
};

/** One plain line telling the model what shape of answer key this subject needs (the section prompt's `answerStyle`). */
export function describeAnswerChecking(profile: SubjectProfile): string {
  return ANSWER_STYLE_TEXT[profile.answerChecking];
}

// --- Answer style: the five neutral choices a person sees. Profiles stay the internal detail. ---------------------------

/** How a learner's answers are written and checked, in plain words. This is what the New pack screen offers. */
export const ANSWER_STYLES = ["calculations", "facts", "written", "code", "language"] as const;
export type AnswerStyle = (typeof ANSWER_STYLES)[number];

export const ANSWER_STYLE_LABELS: Record<AnswerStyle, string> = {
  calculations: "Calculations",
  facts: "Facts and concepts",
  written: "Written answers",
  code: "Code",
  language: "Language practice",
};

/** The profile that builds each style. */
export const PROFILE_FOR_STYLE: Record<AnswerStyle, string> = {
  calculations: "school-maths",
  facts: DEFAULT_PROFILE_ID,
  written: "humanities",
  code: "programming",
  language: "languages",
};

/** Stored packs keep their profile id, so every profile maps onto one style; an unknown id counts as facts and concepts. */
const STYLE_FOR_PROFILE: Record<string, AnswerStyle> = {
  "school-maths": "calculations",
  science: "calculations",
  general: "facts",
  medicine: "facts",
  humanities: "written",
  programming: "code",
  languages: "language",
};

export const styleOfProfile = (profileId: string | undefined): AnswerStyle => (profileId ? STYLE_FOR_PROFILE[profileId] : undefined) ?? "facts";

export const LEVELS = ["Beginner", "Intermediate", "Advanced"] as const;
export type Level = (typeof LEVELS)[number];
