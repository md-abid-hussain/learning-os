import type { StudyEvent } from "@learning-os/schema";

export type { StudyEvent };

/** Mastery on a 0 to 4 scale: 0 Not started, 1 Introduced, 2 Practising, 3 Secure, 4 Mastered. */
export type MasteryLevel = 0 | 1 | 2 | 3 | 4;
export const LEVEL_NAMES = ["Not started", "Introduced", "Practising", "Secure", "Mastered"] as const;

export type GradedOutcome = "correct" | "partial" | "incorrect";

/** The position of an event in the total replay order. */
export interface EventKey {
  ts: number;
  deviceId: string;
  id: string;
}

export interface ConceptEvidence {
  /** Graded answers and card reviews. */
  attempts: number;
  correct: number;
  partial: number;
  incorrect: number;
  hintsUsed: number;
  solutionsViewed: number;
  explained: number;
  cardReviews: number;
  /** Timestamp of the most recent event of any kind on this concept, or null. Used for "last active" only. */
  lastSeen: number | null;
  /** Timestamp of the most recent graded attempt (answer or card review), or null. Time decay runs from here. */
  lastAttempt: number | null;
}

export interface QuestionRecord {
  attempts: number;
  firstOutcome: GradedOutcome;
  lastOutcome: GradedOutcome;
  lastTs: number;
}

/** Help taken on a question since it was last answered. */
export interface PendingAssist {
  hints: number;
  solutionViewed: boolean;
}

export interface ConceptState {
  evidence: ConceptEvidence;
  /** Mastery score between 0 and 1 as of `evidence.lastSeen`, before time decay. */
  score: number;
  questions: Record<string, QuestionRecord>;
  pending: Record<string, PendingAssist>;
}

/** FSRS card state stored as plain numbers so it survives JSON and Firestore. */
export interface CardState {
  questionId: string;
  conceptId: string;
  /** 0 New, 1 Learning, 2 Review, 3 Relearning (the ts-fsrs State enum). */
  fsrsState: 0 | 1 | 2 | 3;
  due: number;
  stability: number;
  difficulty: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  lastReview: number | null;
}

export interface DayActivity {
  events: number;
  answered: number;
  correct: number;
  firstTimeCorrect: number;
  cardReviews: number;
  hintsUsed: number;
  durationMs: number;
  /** Events whose AI work ran on the device / in the cloud. Present only once such an event has been seen. */
  aiDevice?: number;
  aiCloud?: number;
}

export interface ReplayConfig {
  /** Minutes east of UTC used to decide which calendar day an event belongs to. */
  tzOffsetMinutes: number;
}

export interface PackState {
  modelVersion: number;
  packId: string;
  config: ReplayConfig;
  concepts: Record<string, ConceptState>;
  /** Flashcards by question id. */
  cards: Record<string, CardState>;
  /** Activity by calendar day number (days since 1970-01-01 in the configured time zone). */
  days: Record<string, DayActivity>;
  /** Learner interactions folded into this state. Voided events and event types this version does not know are not counted. */
  eventCount: number;
  /** Order key of the last applied event; null before any event. */
  eventWatermark: EventKey | null;
  /** Ids of the most recently applied events, used to recognise re-delivered duplicates. */
  recentIds: string[];
}

export interface Clock {
  now(): number;
}

export const systemClock: Clock = { now: () => Date.now() };

export interface MasteryView {
  conceptId: string;
  /** Score between 0 and 1 after time decay at the requested moment. */
  score: number;
  level: MasteryLevel;
  levelName: (typeof LEVEL_NAMES)[number];
  /** Share of the score kept after time decay, between 0 and 1. */
  retention: number;
  evidence: ConceptEvidence;
}
