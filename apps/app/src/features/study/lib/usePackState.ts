import { useCallback, useEffect, useRef, useState } from "react";
import type { EventInput, PackState, StudyEvent } from "@learning-os/learner-model";
import { loadStudyState, onStudyEvent, recordStudyEvent, type StudyDeps } from "./learner";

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
  /** Counts events written by someone else (the tutor's Undo, another tab). A write that started before one must not publish its state. */
  const outside = useRef(0);
  /** Counts events this screen wrote. A reload that began before one may have read the log without it, so its result is dropped. */
  const localWrites = useRef(0);
  /** Numbers the reloads in the order they start; only the newest may show its result (an older read can finish last). */
  const reloadSeq = useRef(0);

  useEffect(() => {
    let live = true;
    const reload = async (): Promise<void> => {
      const writes = localWrites.current;
      const seq = ++reloadSeq.current;
      try {
        const state = await loadStudyState(packId, deps);
        if (!live || seq !== reloadSeq.current) return; // a newer reload has started: its read is the later one
        // An event was written here while this was reading: the read may be older than it. Read again rather than show less.
        if (localWrites.current !== writes) return reload();
        latest.current = state;
        setLoad({ packId, load: { status: "ready", state } });
      } catch {
        if (live && seq === reloadSeq.current) setLoad({ packId, load: { status: "error", state: null } });
      }
    };
    latest.current = null;
    void reload();
    const off = onStudyEvent((changed, source) => {
      if (changed === packId && source !== me.current) {
        // What this screen holds may now be stale (a take-back, say): drop it at once, so the next write builds on the log, not on it.
        outside.current += 1;
        latest.current = null;
        void reload();
      }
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
        const seen = outside.current;
        const current = latest.current ?? (await loadStudyState(packId, deps));
        const { event, state: built } = await recordStudyEvent({ ...input, packId }, current, { deps, source: me.current });
        localWrites.current += 1;
        // The learner may have moved to another pack while this was being written; the event is saved either way.
        if (currentPack.current === packId) {
          // Someone else wrote while this ran: the state built here may miss their change, so read the log instead.
          const state = outside.current === seen ? built : await loadStudyState(packId, deps);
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

  /**
   * Remove the card of a question: a `card_removed` event takes the card (its schedule) off the deck. The answers and reviews
   * that made it stay, so mastery and the days they count for are untouched. Taking that event back (void) brings the card back.
   * Resolves with the event, or null when the question has no card.
   */
  const removeCard = useCallback(
    (questionId: string): Promise<StudyEvent | null> => {
      // Inside the chain, so a card made by a write still in flight is already in the state when it is looked up.
      const run = async (): Promise<StudyEvent | null> => {
        const card = (latest.current ?? (await loadStudyState(packId, deps))).cards[questionId];
        if (!card) return null;
        const { event } = await recordStudyEvent({ conceptId: card.conceptId, questionId, type: "card_removed", packId }, latest.current ?? (await loadStudyState(packId, deps)), { deps, source: me.current });
        localWrites.current += 1;
        const state = await loadStudyState(packId, deps);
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

  return { ...load, record, reload, removeCard };
}
