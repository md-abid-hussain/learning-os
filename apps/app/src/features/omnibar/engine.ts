import type { Task } from "@learning-os/kernel";
import { z } from "zod";
import { INTENTS, type Intent } from "@/data/intent";
import type { CourseRow } from "@/data/db";

/** What the learner is studying, as one line per course, so answers fit their semester. Real rows from the device database. */
export function courseContext(courses: readonly CourseRow[]): string {
  if (courses.length === 0) return "The learner has not added a course yet.";
  return `The learner is studying: ${courses.map((c) => `${c.title} (now on ${c.unitTitle})`).join("; ")}.`;
}

const STUDY_PARTNER = `You are the study partner inside Learning OS. Answer the learner's question clearly and briefly for a student.
Use plain sentences and short paragraphs. Use a short numbered list only for steps. Never invent sources. If you are unsure, say so.`;

export function askTask(text: string, courses: readonly CourseRow[], command = false): Task {
  const extra = command
    ? "\nThe learner asked you to make something (a quiz, a plan, a summary). Do it now in the answer itself, in plain text."
    : "";
  return {
    kind: "tutor.turn",
    mode: "explain",
    urgency: "interactive",
    system: `${STUDY_PARTNER}${extra}\n${courseContext(courses)}`,
    parts: [{ type: "text", text }],
  };
}

/** Read a page by its address with the cloud's URL context tool, and say what is in it. */
export function importTask(url: string): Task {
  const full = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  return {
    kind: "web.fetch",
    urlContext: true,
    urgency: "interactive",
    system: "You read web pages for a student. Be faithful to the page. Do not add facts it does not contain.",
    parts: [
      {
        type: "text",
        text: `Read this page: ${full}\n\nGive: a title line, a three-sentence summary, and the five key terms or ideas a student should know, as a short list.`,
      },
    ],
  };
}

export const IntentReplySchema = z.object({ intent: z.enum(["ask", "command", "import", "syllabus"]) });

/** The device's step for text the rules could not place: one word out. Only called when the device model is ready. */
export function intentTask(text: string): Task {
  const schema = z.toJSONSchema(IntentReplySchema) as Record<string, unknown>;
  delete schema.$schema;
  return {
    kind: "intent",
    privacy: "device-only",
    urgency: "interactive",
    schema,
    maxOutputTokens: 16,
    system: "Decide what a student typed into a study app. Answer with JSON only.",
    parts: [
      {
        type: "text",
        text: `Text: """${text.slice(0, 1200)}"""\n\nChoose one:\nask = a question or something to explain\ncommand = asks the app to make a quiz, plan, cards or summary\nimport = a web address to read\nsyllabus = a course outline with weeks or units\n\nReturn {"intent": "..."}.`,
      },
    ],
  };
}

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

export const isIntent = (v: unknown): v is Intent => typeof v === "string" && (INTENTS as readonly string[]).includes(v);
