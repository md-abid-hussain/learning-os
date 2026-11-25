import { useCallback, useEffect, useRef, useState } from "react";
import type { EventInput, PackState, StudyEvent } from "@learning-os/learner-model";
import { cardEventsOf, loadStudyState, onStudyEvent, recordStudyEvent, voidEvents, type StudyDeps } from "./learner";

export type StudyStateLoad = { status: "loading"; state: null } | { status: "ready"; state: PackState } | { status: "error"; state: null };

/**
 * A pack's derived learner state (mastery, cards, streak input), loaded from the local log. `record` writes an event
 * and updates the state at once; another screen's events reload it. Works offline: nothing here uses the network.
 */
export function usePackState(packId: string, deps: StudyDeps) {
  const [loaded, setLoad] = useState<{ packId: string; load: StudyStateLoad }>({ packId, load: { status: "loading", state: null } });
  const [tick, setTick] = useState(0);
  // Another pack is a new load: its screens must not show, or record into, the previous pack's state.
  const load: StudyStateLoad = loaded.packId === packId ? loaded.load : { status: "loading", state: null };
  const latest = useRef<PackState | null>(null);
  const me = useRef({});
  const currentPack = useRef(packId);
  currentPack.current = packId;
  // Two events recorded close together must each build on the other's result, so they run one after another.
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let live = true;
    const reload = () =>
      loadStudyState(packId, deps).then(
        (state) => {
          if (!live) return;
          latest.current = state;
          setLoad({ packId, load: { status: "ready", state } });
        },
        () => live && setLoad({ packId, load: { status: "error", state: null } }),
      );
    latest.current = null;
    void reload();
    const off = onStudyEvent((changed, source) => {
      if (changed === packId && source !== me.current) void reload();
    });
    return () => {
      live = false;
      off();
    };
  }, [packId, deps, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);

  const record = useCallback(
    (input: Omit<EventInput, "packId">): Promise<StudyEvent> => {
      const run = async (): Promise<StudyEvent> => {
        const current = latest.current ?? (await loadStudyState(packId, deps));
        const { event, state } = await recordStudyEvent({ ...input, packId }, current, { deps, source: me.current });
        // The learner may have moved to another pack while this was being written; the event is saved either way.
        if (currentPack.current === packId) {
          latest.current = state;
          setLoad({ packId, load: { status: "ready", state } });
        }
        return event;
      };
      const next = chain.current.then(run, run);
      chain.current = next.catch(() => undefined);
      return next;
    },
    [packId, deps],
  );

  /** Remove the card of a question: take back the answers and reviews that made it. Returns how many events were taken back. */
  const removeCard = useCallback(
    (questionId: string): Promise<number> => {
      const run = async (): Promise<number> => {
        const targets = await cardEventsOf(packId, questionId, deps);
        if (targets.length === 0) return 0;
        const state = await voidEvents(packId, targets, { deps, source: me.current });
        if (currentPack.current === packId) {
          latest.current = state;
          setLoad({ packId, load: { status: "ready", state } });
        }
        return targets.length;
      };
      const next = chain.current.then(run, run);
      chain.current = next.catch(() => undefined);
      return next;
    },
    [packId, deps],
  );

  return { ...load, record, reload, removeCard };
}
