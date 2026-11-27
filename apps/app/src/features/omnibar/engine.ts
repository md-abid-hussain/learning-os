import type { Task } from "@learning-os/kernel";
import { z } from "zod";
import type { CourseRow } from "@/data/db";

export const SUGGESTIONS_SCHEMA = z.object({ suggestions: z.array(z.string().min(8).max(90)).min(1).max(3) });

/** Home suggestions, written on the device in the background from the learner's real courses. */
export function suggestTask(courses: readonly CourseRow[], now: number, concepts: Record<string, string[]>): Task {
  const schema = z.toJSONSchema(SUGGESTIONS_SCHEMA) as Record<string, unknown>;
  delete schema.$schema;
  const lines = courses.slice(0, 4).map((c) => {
    const exam = c.examAt ? `exam in ${Math.max(0, Math.ceil((c.examAt - now) / 86_400_000))} days` : "no exam date";
    const topics = (concepts[c.id] ?? []).slice(0, 5).join(", ");
    return `- ${c.title}: ${exam}; topics: ${topics || "none yet"}; ${c.cardsDue} cards due`;
  });
  return {
    kind: "suggest",
    urgency: "background",
    privacy: "device-only",
    schema,
    maxOutputTokens: 300,
    system: "You suggest what a student could do next in a study app. Each suggestion is one short imperative sentence under 80 characters that the app can do: build a quiz, make flashcards, explain a topic, plan the week.",
    parts: [{ type: "text", text: `The student's courses:\n${lines.join("\n")}\n\nReturn {"suggestions": [up to 3 strings]}.` }],
  };
}
