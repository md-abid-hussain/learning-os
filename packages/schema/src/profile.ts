import { z } from "zod";
import { MAX_HINTS } from "./pack";

/** How a learner's answer is checked: the question types a profile writes lean on one of these. */
export const ANSWER_CHECKING = ["exact", "numeric", "rubric", "code"] as const;
export const AnswerCheckingSchema = z.enum(ANSWER_CHECKING);
export type AnswerChecking = z.infer<typeof AnswerCheckingSchema>;

/**
 * A subject profile shapes a build: how many questions of each kind, whether to draw diagrams, how answers are
 * checked, how to talk. Profiles are data (`prompts/profiles/*.json`), so Remote Config can add or tune them without a
 * release. The pack records only the profile id (`Pack.subjectProfile`).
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
  /**
   * The main way this subject's written answers are checked: `exact` (one canonical short answer: a word, a term, a
   * date), `numeric` (a number within a tolerance), `rubric` (marks per criterion) or `code` (the answer is code or its
   * output). It tells the Pack Builder what shape of answer key to write.
   */
  answerChecking: AnswerCheckingSchema,
  /** Relative tolerance for numeric answers in this subject. The build option, when given, wins. */
  numericTolerance: z.number().positive().max(0.5).optional(),
  tone: z.string().min(1),
  /** Subject-specific instructions added to the section prompt. */
  guidance: z.string().min(1),
  /** Words that point at this subject, for detection when the model cannot say (offline, or an unusable reply). */
  keywords: z.array(z.string().min(2).max(40)).max(60).default([]),
});
export type SubjectProfile = z.infer<typeof SubjectProfileSchema>;
