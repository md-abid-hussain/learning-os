import { verifyCitations, type Citation, type Passage, type Source } from "@learning-os/schema";
import type { Task } from "@learning-os/kernel";

/** Passages sent to the model: the device budget is six of about 250 tokens (architecture.md section 7). */
export const ASK_PASSAGES = 6;

export interface Sent {
  /** The label the model cites: P1, P2, ... for this turn only. */
  label: string;
  passage: Passage;
  source: Pick<Source, "id" | "title">;
}

/** Label the passages that go in the prompt. Labels are per turn, so a citation can only name something that was sent. */
export function labelPassages(passages: readonly Passage[], sources: ReadonlyMap<string, Pick<Source, "id" | "title">>): Sent[] {
  return passages.map((passage, i) => ({ label: `P${i + 1}`, passage, source: sources.get(passage.sourceId) ?? { id: passage.sourceId, title: "Source" } }));
}

const RULES = `You answer a student's question using ONLY the passages given.
Write a short, direct answer in plain sentences. After each claim that comes from a passage, cite it like [P2] or [P1][P3].
If the passages do not contain the answer, say so in one sentence and do not guess.
Never cite a label that is not in the list. Never invent facts or sources.`;

export function askTask(question: string, sent: readonly Sent[]): Task {
  const body = sent.map((s) => `[${s.label}] (${s.source.title})\n${s.passage.text}`).join("\n\n");
  return {
    kind: "tutor.turn",
    mode: "explain",
    urgency: "interactive",
    system: RULES,
    scope: { tokens: sent.reduce((n, s) => n + s.passage.tokens, 0), kind: "passages" },
    scopeTrace: { passageIds: sent.map((s) => s.passage.id), sourceIds: [...new Set(sent.map((s) => s.source.id))], tokens: sent.reduce((n, s) => n + s.passage.tokens, 0), kind: "passages" },
    parts: [
      { type: "text", text: `PASSAGES\n${body}\n\nQUESTION\n${question}` },
    ],
  };
}

export interface Answered {
  text: string;
  citations: (Citation & { label: string; title: string })[];
  /** Some citation named a passage that was not sent, or the answer has claims without a citation. */
  partlyUnverified: boolean;
}

/**
 * Pull the [P#] marks out of an answer and keep only those that name a passage that was actually sent. A mark for anything
 * else is dropped from the citations and removed from the text, and the answer is marked "partly unverified".
 */
/** One chip per passage (or web address): two labels that point at the same passage are one citation. First one wins. */
export function dedupeCitations<T extends { passageId: string; webUrl?: string }>(citations: readonly T[]): T[] {
  const seen = new Set<string>();
  return citations.filter((c) => {
    const key = c.webUrl ?? c.passageId;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** A model sometimes cites several passages in one bracket, "[P2, P28]"; read it as "[P2][P28]", the form everything else expects. */
export function normalizeCitationMarks(text: string): string {
  return text.replace(/\[\s*(P\d+(?:\s*[,;&]\s*P?\d+)+)\s*\]/gi, (_m, inner: string) => [...inner.matchAll(/\d+/g)].map((n) => `[P${n[0]}]`).join(""));
}

/** The text with its [P1] markers taken out: no space left before the punctuation that follows one, one space where it sat mid-sentence. */
export function stripCitationMarks(text: string): string {
  return normalizeCitationMarks(text).replace(/(?:\s*\[P\d+\])+(?=\s*(?:[.,;:!?)\]]|$))/g, "").replace(/\s*(?:\[P\d+\]\s*)+/g, " ");
}

export function readCitations(raw: string, sent: readonly Sent[]): Answered {
  const answer = normalizeCitationMarks(raw);
  const byLabel = new Map(sent.map((s) => [s.label, s]));
  const claimed = [...answer.matchAll(/\[P(\d+)\]/g)].map((m) => `P${m[1]}`);
  const unique = [...new Set(claimed)];
  const asCitations = unique.flatMap((label) => {
    const s = byLabel.get(label);
    return s ? [{ passageId: s.passage.id, sourceId: s.source.id, quote: s.passage.text.slice(0, 200), label, title: s.source.title }] : [{ passageId: `unsent-${label}`, sourceId: "", quote: "", label, title: "" }];
  });
  const { citations, partlyUnverified } = verifyCitations(asCitations, sent.map((s) => s.passage.id));
  const sentences = answer.split(/(?<=[.!?])\s+/).filter((x) => x.trim().length > 20);
  const uncited = sentences.length > 0 && citations.length === 0;
  const text = answer.replace(/\[P(\d+)\]/g, (m, n: string) => (byLabel.has(`P${n}`) ? m : ""));
  return { text, citations: dedupeCitations(citations) as Answered["citations"], partlyUnverified: partlyUnverified || uncited };
}
