import type { JobQueue, QueuedJob, TaskKind } from "@learning-os/kernel";
import type { KernelStore } from "./kernelStore";

/**
 * Who may run a waiting task, when several tabs of the app share one device database.
 *
 * - A task whose answer only a live screen can receive (Snap & Solve keeps its questions in memory) belongs to the tab
 *   that queued it. Any other tab leaves it alone; after a restart nobody can receive it, so it is dropped before it
 *   spends a cloud call.
 * - A result is handed to a screen only in the tab that ran the task (`onQueuedJobDone` is in-page). A task another tab ran
 *   simply leaves this tab's queue; whatever it produced reaches the person through the stores that sync, not through the queue.
 * - Every other task may run in whichever tab gets to it first. The tabs take turns under a Web Lock, and each one
 *   re-reads the stored queue before every task, so a task another tab already ran or cancelled is not run again.
 */

/** Task kinds whose result is handed to an in-memory screen. */
const SCREEN_BOUND = new Set<TaskKind>(["solve", "hint"]);

export const isScreenBound = (job: QueuedJob): boolean => SCREEN_BOUND.has(job.task.kind);

/** Whether `tabId` may run this stored job: its own, or one that does not need a screen. */
export const runnableBy = (job: QueuedJob, tabId: string): boolean => job.origin === tabId || !isScreenBound(job);

export interface Restored {
  /** Waiting tasks this tab takes on. */
  adopt: QueuedJob[];
  /** Screen-bound tasks left by a tab that is gone: they must be deleted, not run. */
  drop: QueuedJob[];
}

/** Sort rows read from the device after a restart. `alive` says whether the tab that queued a job is still open. */
export function partitionRestored(rows: readonly QueuedJob[], tabId: string, alive: (origin: string) => boolean): Restored {
  const adopt: QueuedJob[] = [];
  const drop: QueuedJob[] = [];
  for (const job of rows) {
    if (job.origin === tabId) adopt.push(job);
    else if (!isScreenBound(job)) adopt.push(job);
    else if (job.origin === undefined || !alive(job.origin)) drop.push(job);
    // else: screen-bound and its tab is open: not ours to run, not ours to delete.
  }
  return { adopt, drop };
}

/**
 * The queue the Kernel drains. Jobs this tab queued live in memory as well as on the device (the device write may
 * fail); jobs adopted from the device follow the stored queue, so another tab running or cancelling one removes it here.
 */
export function createTabQueue(options: {
  tabId: string;
  store: () => KernelStore | null;
  /** Called after the in-memory list changed. */
  changed(): void;
  jobs: Map<string, QueuedJob>;
  /** Whether the tab that holds a claim is gone (closed or crashed): its claim is then taken back at once instead of waiting for the lease. */
  holderGone?(tabId: string): Promise<boolean>;
}): JobQueue {
  const { tabId, jobs } = options;
  /** Ids whose device write is still in flight (not in the store yet, though they are ours), and ids this tab is removing right now. */
  const writing = new Set<string>();
  const removing = new Set<string>();
  return {
    add: async (job) => {
      // The caller's AbortSignal belongs to the screen that asked. A queued job outlives that screen, so it must not keep a
      // signal that gets aborted on unmount or re-run: it would fail on every drain and block the queue.
      const kept: QueuedJob = { ...job, origin: tabId, task: { ...job.task, signal: undefined } };
      jobs.set(job.id, kept);
      options.changed();
      // Kept on this device too, so a task queued offline survives closing the tab.
      writing.add(job.id);
      try {
        await options.store()?.jobs.add(kept);
      } finally {
        writing.delete(job.id);
        // Now it is known whether the device kept it.
        options.changed();
      }
    },
    all: async () => {
      const store = options.store();
      if (store) {
        const stored = new Map((await store.jobs.all()).map((row) => [row.id, row]));
        let changed = false;
        for (const [id, job] of jobs) {
          // Another tab ran or cancelled it, whoever queued it: the stored queue is the truth. Only a job whose device
          // write has not finished yet is missing from it legitimately. (A failed device write is covered by the store's
          // own in-memory fallback, which `all()` returns.)
          if (!stored.has(id) && !writing.has(id)) {
            jobs.delete(id);
            changed = true;
          }
        }
        for (const [id, row] of stored) {
          // Another tab queued a task anyone may run: pick it up.
          if (!jobs.has(id) && !removing.has(id) && runnableBy(row, tabId)) {
            jobs.set(id, row);
            changed = true;
          }
        }
        if (changed) options.changed();
      }
      return [...jobs.values()].filter((job) => runnableBy(job, tabId));
    },
    remove: async (id) => {
      jobs.delete(id);
      options.changed();
      removing.add(id); // a read that started before this must not bring the job back
      try {
        await options.store()?.jobs.remove(id);
      } finally {
        removing.delete(id);
      }
    },
    claim: async (id, now, leaseMs) => {
      const store = options.store();
      const mine = jobs.get(id);
      if (!store?.jobs.claim) {
        if (!mine || (mine.claimedAt !== undefined && now - mine.claimedAt < leaseMs)) return undefined;
        const claimed = { ...mine, claimedAt: now, claimedBy: tabId };
        jobs.set(id, claimed);
        return claimed;
      }
      if (options.holderGone) {
        const row = (await store.jobs.all()).find((r) => r.id === id);
        if (row?.claimedBy && row.claimedBy !== tabId && (await options.holderGone(row.claimedBy))) await store.jobs.release?.(id, row.attempts ?? 0);
      }
      const claimed = await store.jobs.claim(id, now, leaseMs, tabId);
      // The person changed while the claim was written: their job must not appear in the next person's list.
      if (options.store() !== store) return undefined;
      if (!claimed) {
        // Gone from the device (another tab ran or cancelled it) or held by another tab.
        if (!(await store.jobs.all()).some((row) => row.id === id) && !writing.has(id)) jobs.delete(id);
        return undefined;
      }
      jobs.set(id, claimed);
      return claimed;
    },
    release: async (id, attempts, transientFailures) => {
      const mine = jobs.get(id);
      if (mine) jobs.set(id, { ...mine, attempts, ...(transientFailures !== undefined ? { transientFailures } : {}), claimedAt: undefined, claimedBy: undefined });
      await options.store()?.jobs.release?.(id, attempts, transientFailures);
    },
  };
}
