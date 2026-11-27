import type { SyncResult } from "@learning-os/learner-model";

export type SyncState = "synced" | "syncing" | "attention";

/** Errors that only mean "nothing to report to yet" or "still working": they never need the person's attention. */
const QUIET_CODES = new Set(["no-workspace", "in-flight", "quarantined"]);

const isQuiet = (error: unknown): boolean =>
  typeof error === "object" && error !== null && QUIET_CODES.has((error as { code?: string }).code ?? "");

/** Whether a finished round left something the person should know about. */
export function needsAttention(result: SyncResult): boolean {
  return (
    result.failedSessions.some((failure) => !isQuiet(failure.error)) ||
    result.downloadError !== undefined ||
    result.summaryFailures.some((failure) => !isQuiet(failure.error))
  );
}

export interface SyncControllerDeps {
  /** One round of `syncOnce`. */
  run(options: { force: boolean }): Promise<SyncResult>;
  isOnline(): boolean;
  setState(state: SyncState): void;
}

export interface SyncController {
  /**
   * Ask for a round. Does nothing offline (a write would only queue behind the connection), except to remember that a forced one was asked for. A request that
   * arrives while a round runs is merged into one follow-up round, which is forced if any request was.
   * Resolves when the round that covers this request has finished.
   */
  request(options?: { force?: boolean }): Promise<void>;
  /** Start of the app or a new sign-in: forget a stuck state without running anything. */
  reset(): void;
}

export function createSyncController(deps: SyncControllerDeps): SyncController {
  let running: Promise<void> | null = null;
  let again: { force: boolean } | null = null;
  /** A forced round was asked for while offline (a unit was left, the page hidden): it is run, forced, once the network is back. */
  let owed = false;

  async function round(force: boolean): Promise<void> {
    deps.setState("syncing");
    try {
      deps.setState(needsAttention(await deps.run({ force })) ? "attention" : "synced");
    } catch {
      // `syncOnce` reports most failures in its result; anything thrown (for example the local database) is still "attention".
      deps.setState("attention");
    }
  }

  async function loop(first: boolean): Promise<void> {
    let force = first;
    for (;;) {
      await round(force);
      if (again === null) return;
      force = again.force;
      again = null;
    }
  }

  return {
    request(options = {}) {
      let force = options.force === true;
      if (!deps.isOnline()) {
        if (force) owed = true; // not dropped: whatever was recorded offline goes up when the network is back
        return Promise.resolve();
      }
      if (owed) {
        force = true;
        owed = false;
      }
      if (running) {
        again = { force: force || (again?.force ?? false) };
        return running;
      }
      running = loop(force).finally(() => {
        running = null;
      });
      return running;
    },
    reset() {
      deps.setState("synced");
    },
  };
}
