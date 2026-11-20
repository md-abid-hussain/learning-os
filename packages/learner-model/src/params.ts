/**
 * Every tunable number in the learner model lives here, so the README formula and the code cannot drift.
 * Changing any value changes derived state, so bump MODEL_VERSION: old snapshots are then rebuilt by replay.
 */
export const MODEL_VERSION = 1;

export const DAY_MS = 86_400_000;

export const MASTERY = {
  /** How much one new answer moves the score toward that answer's credit (0 = ignore, 1 = replace). */
  weight: 0.35,
  /** Credit for a graded answer, before hints, solution and confidence adjustments. */
  credit: { correct: 1, partial: 0.5, incorrect: 0 },
  /** Each hint used on a question before answering removes this share of the credit. */
  hintPenalty: 0.25,
  /** Credit is never below this share because of hints alone (three hints is the pack maximum). */
  maxHints: 3,
  /** If the full solution was viewed before answering, the answer is worth at most this credit. */
  solutionViewedCap: 0.25,
  /** A correct answer given with confidence below this counts as a lucky guess. */
  luckyGuessBelow: 0.3,
  luckyGuessFactor: 0.8,
  /** A wrong answer given with confidence at or above this moves the score down faster. */
  confidentlyWrongFrom: 0.7,
  confidentlyWrongWeightFactor: 1.5,
  /** Without practice the score is unchanged for this many days, then halves every halfLifeDays. */
  graceDays: 3,
  halfLifeDays: 30,
  /** Level thresholds on the (decayed) score. */
  levels: {
    practising: 0.35,
    secure: 0.7,
    mastered: 0.9,
    /** Graded attempts needed before a score can count as Secure or Mastered. */
    secureMinAttempts: 3,
    masteredMinAttempts: 5,
  },
} as const;

/** How many recent event ids a snapshot remembers, so re-delivered events are recognised as duplicates. */
export const RECENT_ID_WINDOW = 300;

/** Planning estimates, in minutes. */
export const PLAN = {
  minutesPerCard: 0.5,
  minutesLearn: 10,
  minutesPractise: 8,
  minutesReview: 5,
  /** A secure concept is worth a review when its retention factor falls below this. */
  reviewRetentionBelow: 0.9,
  maxQuestionsPerItem: 5,
  maxCardsListed: 50,
  /** A prerequisite must reach at least this level before a concept that depends on it is suggested. */
  prerequisiteLevel: 2,
} as const;

/** Study session grouping for sync. */
export const SESSION = {
  maxEvents: 300,
  /** A pause longer than this ends a study session. */
  idleGapMs: 30 * 60_000,
} as const;
