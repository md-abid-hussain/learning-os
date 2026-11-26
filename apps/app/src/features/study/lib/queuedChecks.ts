import { extractJson, type Trace } from "@learning-os/kernel";
import { onQueuedJobDone, onSessionCleared } from "@/kernel/runtime";
import { parseQueuedCheck, type TeachBackResult } from "./teachback";

/**
 * Teach-back checks that waited for a connection, kept at module level so they outlive the screen: leave the page, come back
 * when the connection has returned, and the result (or the wait) is still there. One entry per pack and concept. Held in memory
 * (a reload loses it, as it loses the Kernel's own view of who is waiting); the explanation itself is also in the saved draft.
 */
export interface QueuedCheck {
  jobId: string;
  explanation: string;
  keyPoints: readonly string[];
  /** The pack's language, for the words the check ignores. */
  language?: string;
  result?: { value: TeachBackResult; trace: Trace };
  failed?: boolean;
}

const entries = new Map<string, QueuedCheck>();
const listeners = new Set<() => void>();
let listening = false;

export const queuedCheckKey = (packId: string, conceptId: string) => `${packId}.${conceptId}`;
export const queuedCheck = (key: string): QueuedCheck | undefined => entries.get(key);
export function subscribeQueuedChecks(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
const emit = () => listeners.forEach((l) => l());

function listen() {
  if (listening) return;
  listening = true;
  onQueuedJobDone((job, done) => {
    for (const entry of entries.values()) {
      if (entry.jobId !== job.id || entry.result || entry.failed) continue;
      const value = parseQueuedCheck(entry.keyPoints, done.text, extractJson, entry.explanation, entry.language);
      if (value) entry.result = { value, trace: done.trace };
      else entry.failed = true;
      emit();
    }
  });
}

export function rememberQueuedCheck(key: string, entry: QueuedCheck): void {
  listen();
  entries.set(key, entry);
  emit();
}

export function forgetQueuedCheck(key: string): void {
  if (entries.delete(key)) emit();
}

/** Sign-out and a change of person: nothing one person had waiting (their explanation, their result) is shown to the next. */
onSessionCleared(() => {
  entries.clear();
  emit();
});
