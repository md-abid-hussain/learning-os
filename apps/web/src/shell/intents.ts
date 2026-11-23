import { dueCards, type MasteryLevel, weakConcepts } from "@learning-os/learner-model";
import type { Task } from "@learning-os/kernel";
import { conceptRows, continueTarget } from "@/study/overview";
import { cardsPath, learnPath, practicePath } from "@/study/paths";
import type { TodayInput } from "@/study/today";

/**
 * What a typed or spoken request can mean in the command palette (S1.7, S5.3).
 *
 * The Kernel's `classify` task answers with one short word (it is capped at 16 tokens on the device), so the model only picks
 * *what* the learner wants. *Which* pack or concept they mean is found here, in plain code, from the packs on this device: the
 * answer can only ever be something the learner really has, and the model never sees their study data.
 */

export type IntentId = "quiz" | "learn" | "weak" | "cards" | "map" | "test" | "simpler" | "continue";

export const INTENTS: readonly { id: IntentId; describe: string }[] = [
  { id: "quiz", describe: "quiz me or give me practice questions, possibly on a named topic" },
  { id: "learn", describe: "teach me or open the lesson on a topic" },
  { id: "weak", describe: "show my weak or struggling concepts" },
  { id: "cards", describe: "review my flashcards that are due" },
  { id: "map", describe: "show the concept map of a pack" },
  { id: "test", describe: "start a test or mock exam" },
  { id: "simpler", describe: "explain the passage I am reading in simpler words" },
  { id: "continue", describe: "continue studying where I left off, today's plan" },
];

export interface CatalogConcept {
  id: string;
  title: string;
  level: MasteryLevel;
  /** What the concept says, for search. Absent in a catalog built before search existed. */
  summary?: string;
}

/** One pack on this device, with the little the palette needs from the learner's state. */
export interface CatalogPack {
  packId: string;
  title: string;
  base: string;
  concepts: CatalogConcept[];
  weak: CatalogConcept[];
  due: number;
  /** Built from notes that stay on this device: its text is never sent to the cloud, not even to be ranked. */
  deviceBuilt?: boolean;
  /** Where "continue" goes in this pack. */
  continueId: string;
  started: boolean;
}

export function buildCatalog(inputs: readonly TodayInput[], now: number): CatalogPack[] {
  return inputs.map(({ workspaceId, pack, state }) => {
    const rows = conceptRows(pack, state, now);
    const concepts = rows.map((row) => ({ id: row.concept.id, title: row.concept.title, level: row.mastery.level, summary: row.concept.summary }));
    const byId = new Map(concepts.map((c) => [c.id, c]));
    return {
      packId: pack.id,
      title: pack.title,
      base: `/w/${workspaceId}/packs/${pack.id}`,
      concepts,
      weak: weakConcepts(state, pack, now).flatMap((w) => byId.get(w.conceptId) ?? []),
      due: dueCards(state, now).length,
      ...(pack.builtOn === "device" ? { deviceBuilt: true } : {}),
      continueId: continueTarget(pack, state, now).conceptId,
      started: rows.some((row) => row.mastery.evidence.lastSeen !== null),
    };
  });
}

/** The Kernel task that works out what a request means. Device first; the answer is one word. */
export function intentTask(text: string, extra: readonly { id: string; label: string }[] = []): Task {
  return {
    kind: "classify",
    queueIfOffline: false,
    system:
      "You route a short request to one action. Reply with exactly one action id from the list, or the word none. Never explain.\n" +
      [...INTENTS.map((i) => `${i.id}: ${i.describe}`), ...extra.map((e) => `${e.id}: ${e.label}`)].join("\n"),
    parts: [{ type: "text", text }],
  };
}

/** The first whole word of the model's answer that is one of `ids`. Models add punctuation and sentences; ids are never matched inside other words. */
export function parseAnswer(answer: string, ids: readonly string[]): string | null {
  const known = new Set(ids.map((id) => id.toLowerCase()));
  for (const word of answer.toLowerCase().split(/[^a-z0-9-]+/)) if (known.has(word)) return ids.find((id) => id.toLowerCase() === word)!;
  return null;
}

const STOP = new Set(["a", "an", "the", "on", "of", "about", "me", "my", "i", "to", "for", "in", "at", "with", "and", "is", "it", "this", "that", "please", "quiz", "test", "explain", "teach", "open", "show", "start", "learn", "review", "map", "concept", "concepts", "chapter", "pack", "some", "questions", "question", "practice", "practise", "lesson", "can", "you", "want", "need", "let", "lets", "make", "give", "simpler", "easier"]);

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Crude singular, so "equations" finds "Equation" and "cells" finds "cell". */
const stem = (word: string) => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);
const topicWords = (text: string) => words(text).filter((w) => !STOP.has(w)).map(stem);

export type Topic = { kind: "concept"; pack: CatalogPack; concept: CatalogConcept } | { kind: "pack"; pack: CatalogPack };

/**
 * The concept (or pack) the words name. A title matches when most of its meaningful words appear in the request; the concept
 * that covers the most of its own title wins, then the longer title. Nothing is guessed: no match, no topic.
 */
export function findTopic(text: string, catalog: readonly CatalogPack[]): Topic | null {
  const wanted = new Set(topicWords(text));
  if (wanted.size === 0) return null;
  const score = (title: string): number => {
    const own = [...new Set(topicWords(title))];
    if (own.length === 0) return 0;
    const hit = own.filter((w) => wanted.has(w)).length;
    return hit / own.length >= 0.5 ? hit / own.length + own.length / 100 : 0;
  };
  let best: { topic: Topic; score: number } | null = null;
  for (const pack of catalog) {
    for (const concept of pack.concepts) {
      const s = score(concept.title);
      if (s > (best?.score ?? 0)) best = { topic: { kind: "concept", pack, concept }, score: s };
    }
  }
  if (best) return best.topic;
  for (const pack of catalog) {
    const s = score(pack.title);
    if (s > (best?.score ?? 0)) best = { topic: { kind: "pack", pack }, score: s };
  }
  return best?.topic ?? null;
}

export interface IntentContext {
  workspaceId: string;
  /** The route the learner is on, so "explain this simpler" can stay on the page they are reading. */
  pathname: string;
  /** A learner in a class workspace has tests from their teacher. */
  hasTeacherTests: boolean;
}

export interface PlannedAction {
  intent: IntentId;
  label: string;
  to: string;
  /** Set when running it would change study data: the palette asks first. */
  confirm?: string;
  /** Whether the action itself calls a model once it opens (a quiz does not; an explanation does). */
  usesAi: boolean;
}

export type Planned = { ok: true; action: PlannedAction } | { ok: false; reason: string };

const NO_PACKS: Planned = { ok: false, reason: "You don't have a pack yet. Add your own notes first." };
const none = (reason: string): Planned => ({ ok: false, reason });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const LEARN_PATH = /^(\/w\/[^/]+\/packs\/[^/]+)\/learn\/([^/]+)/;

/** Turn an understood intent into a place to go. Pure: the same words and packs always give the same answer. */
export function planIntent(intent: IntentId, text: string, catalog: readonly CatalogPack[], ctx: IntentContext): Planned {
  const topic = findTopic(text, catalog);
  const first = catalog.find((p) => p.started) ?? catalog[0];

  switch (intent) {
    case "quiz": {
      if (!first) return NO_PACKS;
      if (topic?.kind === "concept") return ok("quiz", `Quiz me on ${topic.concept.title}`, practicePath(topic.pack.base, topic.concept.id), false);
      const pack = topic?.pack ?? first;
      return ok("quiz", `Quiz me on ${pack.title}`, practicePath(pack.base), false);
    }
    case "learn": {
      if (!first) return NO_PACKS;
      if (topic?.kind === "concept") return ok("learn", `Learn: ${topic.concept.title}`, learnPath(topic.pack.base, topic.concept.id), false);
      const pack = topic?.pack ?? first;
      return ok("learn", `Learn: ${pack.title}`, learnPath(pack.base, pack.continueId), false);
    }
    case "weak": {
      const packs = topic ? [topic.pack] : [...catalog];
      const weak = packs.flatMap((p) => p.weak);
      if (catalog.length === 0) return NO_PACKS;
      if (weak.length === 0) return none("Nothing is weak right now. Keep going, or open Progress to see everything.");
      return ok("weak", `Open my weak concepts (${weak.length})`, `/w/${ctx.workspaceId}/progress`, false);
    }
    case "cards": {
      const packs = topic ? [topic.pack] : catalog.filter((p) => p.due > 0);
      const pack = packs.find((p) => p.due > 0);
      if (catalog.length === 0) return NO_PACKS;
      if (!pack) return none("No cards are due. You're up to date.");
      return ok("cards", `Review ${plural(pack.due, "due card", "due cards")}`, cardsPath(pack.base), false);
    }
    case "map": {
      const pack = topic?.pack ?? first;
      if (!pack) return NO_PACKS;
      return ok("map", `Open the concept map of ${pack.title}`, `${pack.base}/map`, false);
    }
    case "test": {
      // A test from the teacher is listed on Today. Otherwise a practice test over the whole pack: answering counts toward progress.
      if (ctx.hasTeacherTests && !topic) return ok("test", "Open my tests", `/w/${ctx.workspaceId}/today`, false);
      const pack = topic?.pack ?? first;
      if (!pack) return NO_PACKS;
      return ok("test", `Start a practice test on ${pack.title}`, practicePath(pack.base), false, `Start a practice test on ${pack.title}? Your answers count toward your progress.`);
    }
    case "simpler": {
      const reading = LEARN_PATH.exec(ctx.pathname);
      if (reading) return ok("simpler", "Explain this passage simpler", `${reading[1]}/learn/${reading[2]}?explain=simpler`, true);
      if (!first) return NO_PACKS;
      const concept = topic?.kind === "concept" ? topic : { pack: first, concept: first.concepts.find((c) => c.id === first.continueId)! };
      return ok("simpler", `Explain ${concept.concept.title} simpler`, `${learnPath(concept.pack.base, concept.concept.id)}?explain=simpler`, true);
    }
    case "continue": {
      if (!first) return NO_PACKS;
      return ok("continue", `Continue ${first.title}`, learnPath(first.base, first.continueId), false);
    }
  }
}

function ok(intent: IntentId, label: string, to: string, usesAi: boolean, confirm?: string): Planned {
  return { ok: true, action: { intent, label, to, usesAi, ...(confirm ? { confirm } : {}) } };
}
