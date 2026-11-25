import type { Task } from "@learning-os/kernel";
import { z } from "zod";
import quiz from "../../../prompts/tutor/passage-quiz.json";
import { COMMON, PromptFileSchema, clip, dataPart, renderTemplate } from "../../app/src/kernel/tutor/tutorPrompts";
import { explainTask } from "../../app/src/kernel/tutor/tutorTasks";

export const QUESTION_COUNT = 3;
const QUIZ = PromptFileSchema.extend({ template: z.string().min(1) }).parse(quiz);

/** "Explain this": the web app's own explain task (same prompt, same limits) with the highlighted text as the passage. */
/** The page title is untrusted text, so it is not sent: the instruction names a fixed topic and the passage travels as data. */
export function explainSelection(text: string): Task {
  return explainTask({ conceptTitle: "A passage from a web page", variant: "simpler", passage: text, context: text, language: "en" });
}

export const QuizSchema = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().min(1),
        choices: z.array(z.string().min(1)).length(4),
        answer: z.number().int().min(0).max(3),
        why: z.string().min(1),
      }),
    )
    .length(QUESTION_COUNT),
});
export type Quiz = z.infer<typeof QuizSchema>;

/** "Quiz me on this": three questions as one structured task, asked from the passage only. */
export function quizSelection(text: string): Task {
  return {
    kind: "quiz",
    system: `${COMMON.system}\n\n${QUIZ.system}`,
    parts: [{ type: "text", text: renderTemplate(QUIZ.template, { count: QUESTION_COUNT }) }, dataPart("PASSAGE", clip(text, 3_200))],
    schema: z.toJSONSchema(QuizSchema) as Record<string, unknown>,
    maxOutputTokens: QUIZ.maxOutputTokens ?? 700,
  };
}
