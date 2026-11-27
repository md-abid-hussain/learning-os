import { classesOfPack, classOfPack, forgetClass } from "@/features/classroom/lib/classPackRegistry";
import type { Firestore } from "firebase/firestore";
import { syncOnce, systemClock, type SyncDeps, type SyncResult } from "@learning-os/learner-model";
import { personalDb } from "@/data/db";
import { dbNameForUid, deviceOwner } from "@/data/device";
import { sampleIds } from "@/data/seed";
import { learnerStorage } from "@/features/study/lib/store";
import { storage } from "@/kernel/storage";
import { getRuntimeState, setSyncState } from "@/kernel/runtime";
import { createSyncController, type SyncController, type SyncState } from "./controller";
import { announceRemoteStudyEvents } from "@/features/study/lib/studyEvents";
import { createFirestoreTransport } from "./firestoreTransport";
import { createRecordRemote } from "./recordRemote";
import { announceRecordRound, announceUnreadableSession } from "./notices";
import { syncRecords } from "./recordSync";
import { createTabLink, type TabLink, type UploadCheck } from "./syncTabs";

/**
 * Learner sync for the signed-in person: one `syncOnce` round when the app starts, when the connection comes back,
 * when the tab becomes visible, every five minutes while it is visible (each round with nothing new costs one
 * Firestore read), and forced when the page is hidden (at most once every two minutes) or the person signs out.
 *
 * Only one tab per person runs these rounds: the tab that holds a Web Lock. Every tab records into the same IndexedDB
 * database, so the leader uploads what the others wrote; when the leader closes, the lock passes to another tab.
 */

/** Calm on purpose: the free plan allows 50,000 reads a day across everyone. */
/** Waits before asking again after a round stopped on a token that was not ready (then the ordinary rounds take over). */
export const TOKEN_RETRY_MS = [3_000, 10_000, 30_000];
const TOKEN_CHECK_TIMEOUT_MS = 10_000;

/** A token check that hangs (a stuck network call) counts as not ready instead of holding the round, and the sync chip, forever. */
async function tokenReadyInTime(check: () => Promise<boolean>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([check().catch(() => false), new Promise<boolean>((resolve) => void (timer = setTimeout(() => resolve(false), TOKEN_CHECK_TIMEOUT_MS)))]);
  } finally {
    clearTimeout(timer);
  }
}

/** Switching windows back and forth is not a reason to read every time: a pull on focus at most this often. */
const FOCUS_MIN_GAP_MS = 30_000;

/**
 * A pull because the person came back (the page became visible, or the window got focus) is allowed at most once per `gapMs`:
 * switching tabs ten times a minute is not ten reads. The first call is always allowed. Hiding the page (a forced upload) and the
 * timer are not held by this.
 */
export interface PullGate {
  (): boolean;
  /** Give back the last allowed pull (its request was dropped: offline, nobody answered), so the next one is not held for nothing. */
  release(): void;
}

export function createPullGate(now: () => number = Date.now, gapMs: number = FOCUS_MIN_GAP_MS): PullGate {
  let last = Number.NEGATIVE_INFINITY;
  let before = last;
  const gate = (() => {
    const at = now();
    if (at - last < gapMs) return false;
    before = last;
    last = at;
    return true;
  }) as PullGate;
  gate.release = () => {
    last = before;
  };
  return gate;
}

export const SYNC_INTERVAL_MS = 5 * 60_000;
/** Sign-out waits at most this long for the last upload. Whatever is left stays on the device for the next sign-in. */
const FLUSH_DEADLINE_MS = 6_000;
/** A page hide seals and uploads the session in progress. Without a gap, switching tabs all day would upload dozens of tiny sessions. */
export const FORCE_MIN_GAP_MS = 2 * 60_000;
/** What the last round in this tab left behind, read by `uploadEverythingNow`. */
interface RoundOutcome {
  result: SyncResult;
  recordsFailed: number;
}

interface Running {
  uid: string;
  /** Null while another tab is the leader and this one is waiting for the lock. */
  controller: SyncController | null;
  /** The last finished round of this tab (it is the leader then). */
  last: RoundOutcome | null;
  /** Hand-off to the leader from a tab that is not the leader (and the leader's side of it). */
  link: TabLink | null;
  /** The leader's gap between forced rounds, applied to what other tabs ask for too. */
  gate: ((force: boolean, exempt: boolean) => boolean) | null;
  stop(): void;
}
let running: Running | null = null;

/**
 * Whether a round asked for as `force` really is forced: hiding the page again within the gap is held (no round now; `onRefused`
 * tells the owner how long, and the trailing forced round runs when the gap ends). An exempt request (sign-out, a page being closed) is always forced and restarts the gap.
 */
export function createForceGate(now: () => number = Date.now, gapMs: number = FORCE_MIN_GAP_MS, onRefused?: (delayMs: number) => void): (force: boolean, exempt: boolean) => boolean {
  let lastForced = Number.NEGATIVE_INFINITY;
  return (force, exempt) => {
    if (force && !exempt) {
      const at = now();
      if (at - lastForced < gapMs) {
        // Held back: the person is told when the gap is over, so what was asked for (a session to seal) is not left to the next round.
        onRefused?.(gapMs - (at - lastForced));
        return false;
      }
      lastForced = at;
    } else if (force) lastForced = now();
    return force;
  };
}

/**
 * Run `work` while this tab holds the person's sync lock; `work` returns what to call to stop. Browsers without Web
 * Locks run it at once (every tab syncs: wasteful, never wrong, since uploads are idempotent).
 */
export function whileLeader(uid: string, work: () => () => void): () => void {
  if (typeof navigator === "undefined" || !navigator.locks) return work();
  const abort = new AbortController();
  let release: (() => void) | null = null;
  let stopWork: (() => void) | null = null;
  let stopped = false;
  navigator.locks
    .request(`learning-os-sync-${uid}`, { signal: abort.signal }, () => {
      if (stopped) return undefined; // stopped between the grant and this callback: give the lock straight back
      stopWork = work();
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    })
    .catch((error: unknown) => {
      // Aborted while waiting (this tab stopped before it was ever the leader) is the normal end. Anything else (the lock request
      // refused, or the sync failing to start) is a real fault: it is logged and shown as "attention", not swallowed.
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.warn("Sync could not start in this tab", error);
      setSyncState("attention");
    });
  return () => {
    stopped = true;
    abort.abort();
    stopWork?.();
    release?.();
  };
}

/**
 * Records sync reads the person's own (Personal) database, whichever workspace is open. Right after a different person signs in, that is still the previous
 * person's (the page reloads onto their own a moment later), so nothing is read from it unless it is this person's Personal one.
 */
export function canSyncRecords(uid: string, personalDbName: string): boolean {
  return deviceOwner()?.uid === uid && personalDbName === dbNameForUid(uid);
}

/** `tokenReady` says whether the sign-in token is fit for writes (an upgraded guest's may still say anonymous); asked before every round. */
export function startLearnerSync(db: Firestore, uid: string, tokenReady?: () => Promise<boolean>): void {
  if (running?.uid === uid) return;
  stopLearnerSync();
  setSyncState("synced"); // nothing of the previous person's chip state carries over
  const entry: Running = { uid, controller: null, last: null, link: null, gate: null, stop: () => undefined };
  running = entry;
  entry.link = createTabLink({
    uid,
    open: (name) => (typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(name)),
    leader: () => (entry.controller ? { request: (o) => {
        const forced = entry.gate ? entry.gate(o.force, o.exempt) : o.force;
        // Held back by the gap: the trailing forced round will do it. No ordinary round meanwhile (it would be a read for nothing).
        return o.force && !forced ? Promise.resolve() : entry.controller!.request({ force: forced });
      }, upload: () => strictUpload(entry) } : null),
    // The leader's state, shown here: this tab's chip does not say "synced" while the leader is failing.
    mirror: (state) => {
      if (running?.uid === uid) setSyncState(state);
    },
    currentState: () => getRuntimeState().sync,
    onPacks: (packs) => {
      if (running?.uid === uid) announceRemoteStudyEvents(packs);
    },
  });
  const stopLeading = whileLeader(uid, () => {
    const stopRounds = startRounds(
      db,
      uid,
      tokenReady,
      (controller) => {
        entry.controller = controller;
      },
      (outcome) => {
        entry.last = outcome;
      },
      (state) => entry.link?.announce(state),
      (gate) => {
        entry.gate = gate;
      },
    );
    return () => {
      entry.controller = null;
      entry.gate = null;
      stopRounds();
    };
  });
  // A tab that is not the leader still records events and still sees the page hidden, come back online or be closed: it asks the
  // leader to upload then, so what it recorded does not wait for the leader's own five-minute round.
  // Hiding the page is held to the leader's gap between forced rounds like its own; closing the page is not.
  const forward = (force: boolean, exempt = false) => {
    if (!entry.controller) void entry.link?.request({ force, exempt }, 10_000);
  };
  // Per tab, not shared (see ADR-004): only the leader reads, so alternating between two tabs costs the leader at most two rounds
  // per 30 s, and a shared gate would need cross-tab state for a saving of one read. A pull that was not delivered (offline, no
  // leader answered) gives its allowance back.
  const pull = createPullGate();
  const forwardPull = () => {
    if (entry.controller || !navigator.onLine || !pull()) return;
    void (entry.link?.request({ force: false, exempt: false }, 10_000) ?? Promise.resolve(false)).then((delivered) => {
      if (!delivered) pull.release();
    });
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") forward(true);
    else forwardPull();
  };
  const onPageHide = () => forward(true, true);
  const onOnline = () => forward(false);
  const onFocus = forwardPull;
  document.addEventListener("visibilitychange", onVisibility);
  addEventListener("pagehide", onPageHide);
  addEventListener("online", onOnline);
  addEventListener("focus", onFocus);
  entry.stop = () => {
    document.removeEventListener("visibilitychange", onVisibility);
    removeEventListener("pagehide", onPageHide);
    removeEventListener("online", onOnline);
    removeEventListener("focus", onFocus);
    stopLeading();
    entry.link?.close();
    entry.link = null;
  };
}

function startRounds(db: Firestore, uid: string, tokenReady: (() => Promise<boolean>) | undefined, onController: (controller: SyncController) => void, onRound: (outcome: RoundOutcome) => void = () => undefined, onState: (state: SyncState) => void = () => undefined, onGate: (gate: (force: boolean, exempt: boolean) => boolean) => void = () => undefined): () => void {
  const { events, snapshots } = learnerStorage(uid);
  const deps: SyncDeps = {
    store: events,
    snapshots,
    clock: systemClock,
    tzOffsetMinutes: -new Date().getTimezoneOffset(),
    transport: createFirestoreTransport({
      db,
      uid,
      // Packs built in this app live on the device only (the server has no copy), so there is nobody to send a summary to,
      // except units a teacher assigned: those live in a class workspace, and the class sees the learner's progress on them.
      workspaceOf: (packKey) => classOfPack(uid, packKey),
      alsoIn: (packKey) => classesOfPack(uid, packKey),
      // A class that refuses the summary again and again (the person was removed from it) is dropped, so it stops failing every round.
      onWorkspaceDenied: (workspaceId) => forgetClass(uid, workspaceId),
      onSkipped: ({ sessionId, reason }) => console.warn(`Sync stopped at session ${sessionId}: ${reason}`),
      unreadableStore: {
        load: () => {
          try {
            return JSON.parse(storage.get(`los.unreadable.${uid}`) ?? "{}") as Record<string, { at: number; reason: string }>;
          } catch {
            return {};
          }
        },
        save: (value) => storage.set(`los.unreadable.${uid}`, JSON.stringify(value)),
      },
      onUnreadable: () => {
        if (running?.uid === uid) announceUnreadableSession();
      },
      quarantineStore: {
        load: () => {
          try {
            return JSON.parse(storage.get(`los.quarantine.${uid}`) ?? "{}") as Record<string, { attempts: number; at: number }>;
          } catch {
            return {};
          }
        },
        save: (value) => storage.set(`los.quarantine.${uid}`, JSON.stringify(value)),
      },
      onQuarantined: ({ sessionId, attempts }) =>
        console.warn(`Session ${sessionId} was refused ${attempts} times; it stays on this device and is tried again after a day.`),
    }),
  };
  let tokenRetries = 0;
  let stoppedRounds = false;
  let tokenRetryTimer: ReturnType<typeof setTimeout> | undefined;
  const controller = createSyncController({
    run: async ({ force }) => {
      // Writes with a token that still says anonymous are refused: fix it first, and fail the round (shown, retried) if it cannot be.
      if (tokenReady) {
        if (await tokenReadyInTime(tokenReady)) tokenRetries = 0;
        else {
          // Try again in seconds, not at the next five-minute round: an upgraded account should not sit on refused writes.
          const wait = TOKEN_RETRY_MS[tokenRetries++];
          if (wait !== undefined && !stoppedRounds) {
            clearTimeout(tokenRetryTimer);
            tokenRetryTimer = setTimeout(() => ask(), wait);
          }
          throw new Error("The sign-in token is not ready yet");
        }
      }
      const result = await syncOnce(deps, { force });
      // Events another device wrote are now in the local log: the screens that hold those packs must read them again.
      if (result.downloadedEvents > 0 && running?.uid === uid) {
        announceRemoteStudyEvents(result.packs);
        running.link?.announcePacks(result.packs); // the person's other tabs show their own screens
      }
      let recordsFailed = 0;
      // Courses, sources, threads and notes follow the learner events. Only the Personal database syncs (a group's data stays on the device).
      if (canSyncRecords(uid, personalDb.name)) {
        const samples = sampleIds();
        const records = await syncRecords(personalDb, uid, createRecordRemote(db, uid), { skip: (kind, ref) => (kind === "course" || kind === "pack" ? (kind === "course" ? samples.courses : samples.packs).has(ref) : false) }).catch((error: unknown) => ({ error, failed: 1 }));
        recordsFailed = records.failed;
        if ("replaced" in records && running?.uid === uid) announceRecordRound(records);
        if (records.failed > 0) result.downloadError ??= records.error;
      } else recordsFailed = 1; // not this person's Personal database open: its records were not sent, so they cannot be counted as uploaded
      if (running?.uid === uid) onRound({ result, recordsFailed });
      return result;
    },
    isOnline: () => navigator.onLine,
    // A round still running for a person who has since signed out (or been replaced) must not speak for the new one.
    setState: (state) => {
      if (running?.uid === uid) {
        setSyncState(state);
        onState(state);
      }
    },
  });
  onController(controller);

  // A forced round held back by the gap is run once the gap is over (one is enough, whoever asked), not left to the next round.
  let trailing: ReturnType<typeof setTimeout> | undefined;
  const gate = createForceGate(Date.now, FORCE_MIN_GAP_MS, (delay) => {
    if (trailing !== undefined) return;
    trailing = setTimeout(() => {
      trailing = undefined;
      ask(true);
    }, delay + 50);
  });
  onGate(gate);
  const ask = (force = false, exempt = false) => {
    const forced = gate(force, exempt);
    // A forced round held back by the gap runs later (the trailing round): not as an ordinary round now, which is a read for nothing.
    if (force && !forced) return;
    void controller.request({ force: forced });
  };
  // One gate for coming back, however the browser says it (visible and focus often arrive together).
  const pull = createPullGate();
  // Offline nothing is read: the allowance is kept for when the person is back online.
  const askPull = () => {
    if (navigator.onLine && pull()) ask();
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") ask(true);
    else askPull();
  };
  // Closing the page is the last chance to seal the session in progress: never held back by the gap.
  const onPageHide = () => ask(true, true);
  const onOnline = () => ask();
  // Coming back to the window pulls too (a background tab's timers are slowed down by the browser).
  const onFocus = askPull;

  // The leader tab may be in the background while another tab is in front, so the interval does not wait for visibility.
  const timer = setInterval(() => ask(), SYNC_INTERVAL_MS);
  document.addEventListener("visibilitychange", onVisibility);
  addEventListener("pagehide", onPageHide);
  addEventListener("online", onOnline);
  addEventListener("focus", onFocus);
  ask();
  return () => {
    stoppedRounds = true;
    clearInterval(timer);
    clearTimeout(tokenRetryTimer);
    clearTimeout(trailing);
    document.removeEventListener("visibilitychange", onVisibility);
    removeEventListener("pagehide", onPageHide);
    removeEventListener("online", onOnline);
    removeEventListener("focus", onFocus);
  };
}

export function stopLearnerSync(): void {
  running?.stop();
  running = null;
}

export type { UploadCheck };

/**
 * For "remove my data": upload everything now, in this tab, and say whether all of it is in the account. Strict on purpose:
 * offline, a tab that is not the one syncing, or any session, record or download that did not go through (quiet ones such as a
 * set-aside session included) means "not everything is there", so nothing may be removed. Summaries a class has nowhere to
 * go to yet are not the person's work (they are made from it again), so they do not count.
 */
export async function uploadEverythingNow(uid: string): Promise<UploadCheck> {
  if (!navigator.onLine) return "offline";
  const entry = running;
  if (!entry?.link || entry.uid !== uid) return "not-leader";
  return entry.link.upload(30_000);
}

/** The leader's strict upload (see `uploadEverythingNow`). */
async function strictUpload(entry: Running): Promise<UploadCheck> {
  if (!navigator.onLine) return "offline";
  if (!entry.controller) return "not-leader";
  entry.last = null;
  await entry.controller.request({ force: true });
  const last = entry.last as RoundOutcome | null;
  if (!last) return navigator.onLine ? "left-behind" : "offline"; // no round finished: offline, or the round itself failed
  const summaryProblem = last.result.summaryFailures.some((f) => (f.error as { code?: string } | null)?.code !== "no-workspace");
  return last.result.failedSessions.length === 0 && last.result.downloadError === undefined && !summaryProblem && last.recordsFailed === 0 ? "ok" : "left-behind";
}

/** "Sync now": run here when this tab is the leader, otherwise ask the leader. A forced round is held to the two-minute gap unless `exempt` is passed. */
export function requestSync(options: { force?: boolean } = {}): Promise<void> {
  return (running?.link?.request(options) ?? Promise.resolve(true)).then(() => undefined);
}

/**
 * Upload everything sealed and the session in progress before the person signs out, from any tab: a tab that is not the leader
 * asks the leader and waits for its answer. Never throws and never waits longer than the deadline: a failed or slow upload stays
 * on this device and is retried at the next sign-in.
 */
export async function flushLearnerSync(): Promise<void> {
  await running?.link?.flush(FLUSH_DEADLINE_MS);
}
