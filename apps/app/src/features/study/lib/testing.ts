import {
  MemoryEventStore,
  MemorySnapshotStore,
  type EventInput,
  type PackState,
  type StudyEvent,
  replay,
} from "@learning-os/learner-model";
import type { StudyDeps } from "./learner";

/** Study dependencies backed by memory and a clock the test controls. Used by tests only. */
export function memoryStudyDeps(start = 1_700_000_000_000): StudyDeps & { now: number; ids: number } {
  const deps = {
    events: new MemoryEventStore(),
    snapshots: new MemorySnapshotStore(),
    clock: { now: () => deps.now },
    deviceId: () => "test-device",
    newId: () => `evt-${++deps.ids}`,
    now: start,
    ids: 0,
  };
  return deps;
}

/** A study event with defaults, for building state in tests. */
export function event(partial: Partial<StudyEvent> & Pick<StudyEvent, "type" | "conceptId" | "ts">): StudyEvent {
  return {
    v: 1,
    id: `e-${partial.ts}-${partial.type}-${partial.questionId ?? ""}-${partial.conceptId}`,
    deviceId: "test-device",
    packId: "sample-math-8",
    outcome: "none",
    ...partial,
  };
}

export function stateFrom(events: StudyEvent[], packId = "sample-math-8"): PackState {
  return replay(events, { packId });
}

export type { EventInput };
