import { AgentRefSchema } from "@learning-os/schema";
import { z } from "zod";
import { db, getKv, setKv } from "@/data/db";

/**
 * A course the study agent drafted (`propose_course`): units and topics, with the pages it read. New course opens it in
 * review (`/course/new?draft=<id>`), where the learner edits it before anything is built. Kept on this device only.
 *
 * Contract for New course (session 3): read it with `loadCourseDraft(id)`; it is `null` when missing or malformed.
 */
export const CourseDraftSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/),
  title: z.string().min(1).max(120),
  /** What the learner wants to be able to do ("build a multiplayer shooter in UE 5.8"). */
  goal: z.string().max(500),
  /** "beginner", "intermediate", "advanced", or the learner's own words. */
  level: z.string().max(40),
  units: z
    .array(
      z.strictObject({
        title: z.string().min(1).max(120),
        topics: z.array(z.string().min(1).max(120)).max(40),
        /** Labels of `citations` this unit rests on. */
        cites: z.array(z.string().regex(/^[PW]\d{1,3}$/)).max(10).default([]),
      }),
    )
    .min(1)
    .max(60),
  /** What the agent read: web pages (`W#`) and the learner's own material (`P#`). */
  citations: z.array(AgentRefSchema).max(40).default([]),
  /** The thread the draft came from, so New course can link back to it. */
  threadId: z.string().max(80).optional(),
  createdAt: z.number().int().nonnegative(),
});
export type CourseDraft = z.infer<typeof CourseDraftSchema>;
export type CourseDraftInput = z.input<typeof CourseDraftSchema>;

const key = (id: string) => `agent.courseDraft.${id}`;

export const newDraftId = (): string => `d${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;

/** Validate and keep a draft. Throws on a draft that does not match the schema. */
export async function saveCourseDraft(input: CourseDraftInput): Promise<CourseDraft> {
  const draft = CourseDraftSchema.parse(input);
  await setKv(key(draft.id), draft);
  return draft;
}

/** The draft, or null when it is gone or no longer valid. */
export async function loadCourseDraft(id: string): Promise<CourseDraft | null> {
  const raw = await getKv<unknown>(key(id), null);
  const parsed = CourseDraftSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export async function deleteCourseDraft(id: string): Promise<void> {
  await db.kv.delete(key(id));
}

/** Where New course opens a draft. */
export const courseDraftRoute = (id: string): string => `/course/new?draft=${encodeURIComponent(id)}`;
