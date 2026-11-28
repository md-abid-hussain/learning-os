import { useEffect, useState } from "react";
import { db } from "@/data/db";
import { loadStudyState, onStudyEvent } from "./learner";
import { packKeyFor } from "./store";
import type { TodayInput } from "./today";
import { useAllPacks } from "./usePacks";
import { useStudyDeps, useUid } from "./useStudyDeps";

/**
 * Every pack on this device with its learner state, for the Today queue and Progress. Reloads when an event is written
 * anywhere in this tab. `undefined` while loading.
 */
export function useTodayInputs(): TodayInput[] | undefined {
  const packs = useAllPacks();
  const deps = useStudyDeps();
  const uid = useUid();
  // Kept with the person it was read for: after sign-in finishes the uid changes, and the first person's (empty, "local") state must not stand in for the account's.
  const [read, setRead] = useState<{ uid: string; inputs: TodayInput[] } | undefined>();
  const [tick, setTick] = useState(0);

  useEffect(() => onStudyEvent(() => setTick((n) => n + 1)), []);

  useEffect(() => {
    if (!packs) return;
    let live = true;
    void (async () => {
      const titles = new Map((await db.courses.toArray()).map((c) => [c.id, c.title]));
      return Promise.all(packs.map(async ({ pack, row }) => ({ pack, state: await loadStudyState(packKeyFor(uid, pack.id), deps), courseTitle: titles.get(row.courseId) })));
    })().then((all) => {
      if (live) setRead({ uid, inputs: all });
    });
    return () => {
      live = false;
    };
  }, [packs, deps, uid, tick]);

  return read?.uid === uid ? read.inputs : undefined;
}
