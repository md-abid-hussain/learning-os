import type { Trace } from "@learning-os/kernel";
import { onQueuedJobDone } from "@/ai/runtime";
import { storage } from "@/lib/storage";

/**
 * Recordings made offline (S5.2 "Recorded offline"). The recording itself waits in the Kernel's queue, which keeps it on this
 * device across a reload. This inbox remembers which field it belongs to and keeps the transcript when it comes back, so the
 * words are not lost if the learner has left the screen by then: the field takes them the next time it opens.
 */

const FIELD = (key: string) => `learningOs.dictation.v1.field.${key}`;
const JOB = (jobId: string) => `learningOs.dictation.v1.job.${jobId}`;

export interface PendingDictation {
  jobId: string;
  durationMs: number;
  /** Set once the connection came back and the recording was transcribed. */
  transcript?: string;
  trace?: Trace;
}

type Listener = (fieldKey: string) => void;
const listeners = new Set<Listener>();
const notify = (fieldKey: string) => {
  for (const listener of [...listeners]) listener(fieldKey);
};

function read(fieldKey: string): PendingDictation | null {
  try {
    const value = JSON.parse(storage.get(FIELD(fieldKey)) ?? "null") as PendingDictation | null;
    return value && typeof value.jobId === "string" ? value : null;
  } catch {
    return null;
  }
}

export const dictationInbox = {
  pending: read,
  remember(fieldKey: string, jobId: string, durationMs: number) {
    storage.set(FIELD(fieldKey), JSON.stringify({ jobId, durationMs } satisfies PendingDictation));
    storage.set(JOB(jobId), fieldKey);
  },
  /** The field has taken the transcript, or the learner deleted the recording. */
  forget(fieldKey: string) {
    const pending = read(fieldKey);
    if (pending) storage.remove(JOB(pending.jobId));
    storage.remove(FIELD(fieldKey));
  },
  /** A queued recording was transcribed. Ignored for a job this inbox does not know. */
  deliver(jobId: string, transcript: string, trace: Trace) {
    const fieldKey = storage.get(JOB(jobId));
    if (!fieldKey) return;
    const pending = read(fieldKey);
    if (!pending || pending.jobId !== jobId) return;
    storage.set(FIELD(fieldKey), JSON.stringify({ ...pending, transcript, trace } satisfies PendingDictation));
    notify(fieldKey);
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

let started = false;
/** Listen for recordings that were transcribed after the connection came back. Called once when the app starts. */
export function startDictationInbox(): void {
  if (started) return;
  started = true;
  onQueuedJobDone((job, result) => {
    if (job.task.kind === "transcribe") dictationInbox.deliver(job.id, result.text, result.trace);
  });
}
