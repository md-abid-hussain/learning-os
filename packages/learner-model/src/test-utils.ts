import fc from "fast-check";
import type { Pack, StudyEvent } from "@learning-os/schema";

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
/** A fixed start so tests never read the real clock: 2026-11-20T09:00:00Z. */
export const T0 = Date.UTC(2026, 10, 20, 9, 0, 0);

let counter = 0;

/** Build one event with sensible defaults. Ids are unique within a test run. */
export function ev(partial: Partial<StudyEvent> & Pick<StudyEvent, "type">): StudyEvent {
  counter += 1;
  return {
    v: 1,
    id: `e${String(counter).padStart(6, "0")}`,
    ts: T0,
    deviceId: "dev-a",
    packId: "pack1",
    conceptId: "c1",
    outcome: "none",
    ...partial,
  };
}

export const answer = (
  outcome: "correct" | "partial" | "incorrect" | "none",
  extra: Partial<StudyEvent> = {},
): StudyEvent => ev({ type: "answered", questionId: "q1", outcome, ...extra });

/** A small pack: c1 -> c2 -> c3 chain, plus c4 independent. */
export function makePack(): Pack {
  const explanations = { simple: "s", standard: "m", deep: "d" };
  const concept = (id: string, prerequisites: string[] = []) => ({
    id,
    title: id,
    summary: id,
    prerequisites,
    explanations,
    sourceRefs: [],
  });
  const question = (id: string, conceptIds: string[]) => ({
    id,
    conceptIds,
    type: "numeric" as const,
    stem: "stem",
    answer: "42",
    hintLadder: [],
  });
  return {
    schemaVersion: 1,
    id: "pack1",
    title: "Pack",
    subjectProfile: "maths",
    level: "8",
    language: "en",
    concepts: [concept("c1"), concept("c2", ["c1"]), concept("c3", ["c2"]), concept("c4")],
    questions: [question("q1", ["c1"]), question("q2", ["c1"]), question("q3", ["c2"]), question("q4", ["c3"])],
    workedExamples: [],
    diagrams: [],
  };
}

const outcomes = ["correct", "partial", "incorrect", "none"] as const;
const types = ["explained", "answered", "hint_used", "card_reviewed", "solution_viewed"] as const;

/**
 * Random study events for one pack. Ids are unique (index-based), timestamps collide often on purpose so
 * the device and id tie-breakers are exercised, and some events carry confidence and a question.
 */
export const eventsArb = (options: { max?: number; packId?: string } = {}): fc.Arbitrary<StudyEvent[]> =>
  fc
    .array(
      fc.record({
        ts: fc.integer({ min: 0, max: 40 }).map((n) => T0 + n * 6 * HOUR),
        deviceId: fc.constantFrom("dev-a", "dev-b", "dev-c"),
        conceptId: fc.constantFrom("c1", "c2", "c3", "c4"),
        questionId: fc.option(fc.constantFrom("q1", "q2", "q3", "q4"), { nil: undefined }),
        type: fc.constantFrom(...types),
        outcome: fc.constantFrom(...outcomes),
        confidence: fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: undefined }),
        durationMs: fc.option(fc.integer({ min: 0, max: 60_000 }), { nil: undefined }),
      }),
      { maxLength: options.max ?? 40 },
    )
    .map((rows) =>
      rows.map((row, i): StudyEvent => {
        const event: StudyEvent = {
          v: 1,
          id: `ev-${String(i).padStart(4, "0")}`,
          ts: row.ts,
          deviceId: row.deviceId,
          packId: options.packId ?? "pack1",
          conceptId: row.conceptId,
          type: row.type,
          outcome: row.outcome,
        };
        if (row.questionId !== undefined) event.questionId = row.questionId;
        if (row.confidence !== undefined) event.confidence = row.confidence;
        if (row.durationMs !== undefined) event.durationMs = row.durationMs;
        return event;
      }),
    );

/** Deterministic shuffle driven by a fast-check generated seed list. */
export function shuffled<T>(items: readonly T[], swaps: readonly number[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = (swaps[i % Math.max(1, swaps.length)] ?? 0) % (i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
