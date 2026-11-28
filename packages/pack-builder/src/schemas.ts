import { MAX_HINTS } from "@learning-os/schema";
import { z } from "zod";

/**
 * What the model returns for each step. These are not the pack format: ids, concept links and rubric ids are
 * added when the pack is assembled, and every finished question is checked again against the pack schema.
 */

const text = z.string().trim().min(1);

export const OutlineSchema = z.object({
  concepts: z
    .array(
      z.object({
        title: text.max(120),
        summary: text.max(600),
        /** Titles of other concepts in this outline that the learner should know first. */
        prerequisites: z.array(text).max(8).default([]),
        sourceRefs: z
          .array(z.object({ sourceId: text, page: z.number().int().positive().optional() }))
          .max(12)
          .default([]),
        /** The visual plan (C15): most concepts need none. Anything unexpected reads as none. */
        visual: z.enum(["none", "diagram", "image", "chart"]).catch("none").default("none"),
        visualReason: z.string().trim().max(200).optional().catch(undefined),
        /** For `image`: a few search words for a real picture or photo of it. */
        imageQuery: z.string().trim().max(100).optional().catch(undefined),
      }),
    )
    .min(1)
    .max(60),
});
export type OutlineOutput = z.infer<typeof OutlineSchema>;

const RubricCriterion = z.object({ description: text, marks: z.number().positive().max(20) });

export const SectionQuestionSchema = z.object({
  type: z.enum(["mcq", "short", "numeric", "long"]),
  stem: text,
  options: z.array(text).max(8).optional(),
  answer: text,
  hintLadder: z.array(text).max(MAX_HINTS).default([]),
  rubric: z.object({ criteria: z.array(RubricCriterion).min(1).max(8) }).optional(),
});
export type SectionQuestion = z.infer<typeof SectionQuestionSchema>;

export const SectionSchema = z.object({
  explanations: z.object({ simple: text, standard: text, deep: text }),
  questions: z.array(SectionQuestionSchema).max(14).default([]),
  workedExamples: z
    .array(z.object({ problem: text, steps: z.array(text).min(1).max(20) }))
    .max(4)
    .default([]),
  /** What a learner should be able to say about the concept. Asked for in the same call as the explanations; cleaned when the pack is assembled. */
  keyPoints: z.array(text).max(12).default([]),
  /** Questions a learner might ask that this concept answers, for offline search. Cleaned when the pack is assembled. */
  questionsAnswered: z.array(z.string()).optional().catch(undefined),
  /** Other names and phrasings for the concept (synonyms, abbreviations, everyday words), for offline search. A malformed list never fails the section: it is only left out. */
  alsoCalled: z.array(z.string()).optional().catch(undefined),
});
export type SectionOutput = z.infer<typeof SectionSchema>;

export const DiagramReplySchema = z.object({
  diagram: z
    .object({
      format: z.enum(["svg", "mermaid"]),
      content: text,
      alt: text.max(500),
    })
    .nullable(),
});
export type DiagramReply = z.infer<typeof DiagramReplySchema>;

export const VerifyReplySchema = z.object({
  value: z.union([z.number(), z.string()]),
  unit: z.string().optional(),
});
export type VerifyReply = z.infer<typeof VerifyReplySchema>;
