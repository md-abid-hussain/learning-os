import { runStructured, type Kernel } from "@learning-os/kernel";
import { PackSchema } from "@learning-os/schema";
import { db } from "@/data/db";
import { loadStudyState, recordStudyEvent, type StudyDeps } from "@/features/study/lib/learner";
import { packKeyFor } from "@/features/study/lib/store";
import { candidateConcepts, resolveVerdicts, verdictEvent, verdictTask, VerdictSchema } from "./verdict";

export interface Noted {
  title: string;
  correct: boolean;
  ranOn?: "device" | "cloud";
  /** What was written, so the learner can take it back: the event, its time, and the pack state it went into. */
  eventId: string;
  ts: number;
  conceptId: string;
  packKey: string;
  undone?: boolean;
}

/**
 * After a Quiz me or Check my work turn: ask for a structured verdict, then write the same `answered` events Practice writes
 * (a wrong answer becomes a card). Never throws: a verdict that cannot be read or run just means nothing is recorded. An
 * aborted `signal` (the learner moved on or left) stops it before the call and before every write.
 */
export async function recordVerdicts(input: { kernel: Kernel | null; courseId: string | null; uid: string; deps: StudyDeps; asked: string; answer: string; reply: string; signal?: AbortSignal }): Promise<Noted[]> {
  const { kernel, signal } = input;
  if (!kernel || signal?.aborted) return [];
  // Sign-in has not resolved the person yet: a mark could not be filed (and a model call would be wasted). Marks are a side effect of
  // the answer, which is unaffected; the learner is not told, and the next Quiz me or Check my work turn records as usual.
  if (input.deps.settled === false) return [];
  try {
    const rows = input.courseId ? await db.packs.where("courseId").equals(input.courseId).toArray() : await db.packs.toArray();
    const packs = rows.flatMap((r) => {
      const p = PackSchema.safeParse(r.pack);
      return p.success ? [p.data] : [];
    });
    const concepts = candidateConcepts(packs, `${input.asked} ${input.answer} ${input.reply}`);
    if (concepts.length === 0) return [];
    const task = { ...verdictTask({ asked: input.asked, answer: input.answer, reply: input.reply, concepts }), ...(signal ? { signal } : {}) };
    const result = await runStructured(kernel, task, VerdictSchema, { escalate: false });
    if (result.status !== "done" || signal?.aborted) return [];
    const target = result.runs[result.runs.length - 1]?.trace.target;
    const ranOn = target === "device" || target === "cloud" ? target : undefined;
    const noted: Noted[] = [];
    for (const v of resolveVerdicts(result.value, concepts, ranOn)) {
      if (signal?.aborted) break;
      const packKey = packKeyFor(input.uid, v.pack.id);
      const state = await loadStudyState(packKey, input.deps);
      const event = verdictEvent(v, state, packKey, ranOn);
      if (!event) continue;
      const { event: written } = await recordStudyEvent(event, state, { deps: input.deps });
      noted.push({ title: v.title, correct: v.correct, ranOn, eventId: written.id, ts: written.ts, conceptId: v.conceptId, packKey });
    }
    return noted;
  } catch {
    return [];
  }
}
