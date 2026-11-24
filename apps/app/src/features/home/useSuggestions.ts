import { runStructured } from "@learning-os/kernel";
import { PackSchema } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect } from "react";
import { db, getKv, setKv } from "@/data/db";
import { useCourses } from "@/data/hooks";
import type { Suggestion } from "@/data/home";
import { suggestTask, SUGGESTIONS_SCHEMA } from "@/features/omnibar/engine";
import { getRuntimeState, trackedKernel, useRuntime } from "@/kernel/runtime";

const KEY = "suggest.v1";
interface Stored {
  day: string;
  items: string[];
}
const dayOf = (t: number) => new Date(t).toDateString();
let writing = false;

/**
 * Home suggestions: the rule-based ones from the learner's data are always there; once a day, when the device model is
 * ready, the device writes better ones in the background (product-spec §3.1). Skipped when the device is not ready.
 */
export function useSuggestions(fallback: readonly Suggestion[]): Suggestion[] {
  const courses = useCourses();
  const { device } = useRuntime();
  const stored = useLiveQuery(() => getKv<Stored | null>(KEY, null), []);

  useEffect(() => {
    if (!courses || courses.length === 0 || device !== "ready" || writing || stored === undefined) return;
    if (stored?.day === dayOf(Date.now())) return;
    writing = true;
    void (async () => {
      try {
        if (getRuntimeState().device !== "ready") return;
        const kernel = trackedKernel();
        if (!kernel) return;
        const rows = await db.packs.toArray();
        const concepts: Record<string, string[]> = {};
        for (const r of rows) {
          const p = PackSchema.safeParse(r.pack);
          if (p.success) (concepts[r.courseId] ??= []).push(...p.data.concepts.map((c) => c.title));
        }
        const result = await runStructured(kernel, suggestTask(courses, Date.now(), concepts), SUGGESTIONS_SCHEMA, { escalate: false });
        if (result.status === "done") await setKv(KEY, { day: dayOf(Date.now()), items: result.value.suggestions } satisfies Stored);
      } catch {
        // The device could not write them: the rule-based ones stay.
      } finally {
        writing = false;
      }
    })();
  }, [courses, device, stored]);

  if (stored && stored.day === dayOf(Date.now()) && stored.items.length > 0) {
    return stored.items.map((text, i) => ({ id: `device-${i}`, text }));
  }
  return [...fallback];
}
