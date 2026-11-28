import type { Message, Proposal, Thread, ThreadSurface } from "@learning-os/schema";
import { db, type LearningOsDB } from "@/data/db";
import { removeSearchEntry, saveSearchEntry } from "@/data/searchEntry";

/**
 * Saved agent conversations (plan 3.3 "History"): Library and omnibar questions are threads in the same `threads` and
 * `messages` tables as the Tutor's, with a `surface`, so they sync the same way. A row written before `surface` existed
 * is a Tutor thread.
 */

export type StoredMessage = Message & { threadId: string; taskId?: string };

export const surfaceOf = (thread: Pick<Thread, "surface">): ThreadSurface => thread.surface ?? "tutor";

const newId = (prefix: string) => `${prefix}${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;

/** A thread's title: its first question, on one line. */
export const titleFrom = (question: string): string => question.replace(/\s+/g, " ").trim().slice(0, 120) || "Question";

export async function createThread(surface: ThreadSurface, title: string, courseId: string | null = null, database: LearningOsDB = db, now = Date.now()): Promise<Thread> {
  const thread: Thread = { id: newId("t"), courseId, mode: "explain", scope: { course: true, sourceIds: [], web: true }, summary: "", messageCount: 0, title: titleFrom(title), surface, updatedAt: now };
  await database.threads.put(thread);
  return thread;
}

/** The most recent threads of a surface, newest first. */
export async function recentThreads(surface: ThreadSurface, limit = 20, database: LearningOsDB = db): Promise<Thread[]> {
  const all = await database.threads.orderBy("updatedAt").reverse().toArray();
  return all.filter((t) => surfaceOf(t) === surface).slice(0, limit);
}

export async function threadMessages(threadId: string, database: LearningOsDB = db): Promise<StoredMessage[]> {
  return database.messages.where("threadId").equals(threadId).sortBy("createdAt");
}

export interface NewMessage {
  role: Message["role"];
  text: string;
  steps?: Message["steps"];
  refs?: Message["refs"];
  proposals?: Message["proposals"];
  trace?: Message["trace"];
  /** Answered from general knowledge (see `offMaterial`). */
  offMaterial?: boolean;
  /** Google's Search suggestions for a web-grounded answer: kept beside the message (see `searchEntry`). */
  searchEntry?: string;
}

/** Add a message and bump the thread. The thread's count is capped by the schema, so an over-long thread stops counting, not saving. */
export async function appendMessage(threadId: string, input: NewMessage, database: LearningOsDB = db, now = Date.now()): Promise<StoredMessage> {
  const message: StoredMessage = {
    id: newId("m"),
    threadId,
    role: input.role,
    text: input.text.slice(0, 20_000),
    blocks: [],
    citations: [],
    // Within the synced schema's limits, so the message also shows on the learner's other devices.
    steps: (input.steps ?? []).slice(-40),
    refs: (input.refs ?? []).slice(0, 40),
    proposals: (input.proposals ?? []).slice(0, 10),
    ...(input.trace ? { trace: input.trace } : {}),
    ...(input.offMaterial ? { offMaterial: true } : {}),
    createdAt: now,
  };
  await database.transaction("rw", database.messages, database.threads, database.kv, async () => {
    // Messages are listed by time: an answer that comes back in the same millisecond as its question still sorts after it.
    const last = (await database.messages.where("threadId").equals(threadId).sortBy("createdAt")).at(-1);
    if (last && last.createdAt >= message.createdAt) message.createdAt = last.createdAt + 1;
    await database.messages.put(message);
    const thread = await database.threads.get(threadId);
    if (thread) await database.threads.put({ ...thread, messageCount: Math.min(thread.messageCount + 1, 500), updatedAt: now });
    if (input.searchEntry) await saveSearchEntry(message.id, input.searchEntry, database);
  });
  return message;
}

/** Record what the learner chose on a proposal card. */
export async function setProposalOutcome(messageId: string, proposalId: string, outcome: Proposal["outcome"], patch: Partial<Proposal> = {}, database: LearningOsDB = db, now = Date.now()): Promise<void> {
  await database.transaction("rw", database.messages, async () => {
    const message = await database.messages.get(messageId);
    if (!message) return;
    const proposals = (message.proposals ?? []).map((p) => (p.id === proposalId ? ({ ...p, ...patch, kind: p.kind, id: p.id, outcome, decidedAt: now } as Proposal) : p));
    await database.messages.put({ ...message, proposals });
  });
}

export async function deleteThread(threadId: string, database: LearningOsDB = db): Promise<void> {
  const ids = (await database.messages.where("threadId").equals(threadId).primaryKeys()) as string[];
  await database.transaction("rw", database.messages, database.threads, database.kv, async () => {
    await database.messages.where("threadId").equals(threadId).delete();
    await database.threads.delete(threadId);
    for (const id of ids) await removeSearchEntry(id, database);
  });
}
