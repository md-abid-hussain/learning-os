import type { SyncState } from "./controller";

/** At most this many pack ids are relayed at once, each once. */
const MAX_PACKS = 200;
const boundedPacks = (ids: readonly unknown[]): string[] => [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))].slice(0, MAX_PACKS);

/**
 * Hand-off between the tabs of one person. Only the tab holding the sync lock (the leader) runs rounds, but every tab records
 * events and every tab can be where the person signs out. Over a BroadcastChannel named for the person:
 *  - a tab that is not the leader sends "sync now", "flush" and "upload everything" to the leader and waits for its answer;
 *  - the leader announces its sync state, and the other tabs show it (so the chip is not "synced" while the leader is failing);
 *  - a tab that has just opened says hello, and the leader answers with its state.
 *  - the leader tells every tab which packs a download changed (their opaque ids), so each tab's open screens read them again.
 * Nothing here talks to the server, and a message carries no study data of the person's: commands, a state word, pack ids.
 */

export type UploadCheck = "ok" | "offline" | "not-leader" | "left-behind";

export interface ChannelLike {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  removeEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  close(): void;
}

type Message =
  | { t: "req"; id: string; kind: "sync" | "flush" | "upload"; force: boolean; exempt: boolean }
  | { t: "done"; id: string; check?: UploadCheck }
  | { t: "state"; state: SyncState }
  | { t: "packs"; packs: string[] }
  | { t: "hello" };

export interface LeaderApi {
  /** `exempt`: not held back by the leader's gap between forced rounds (sign-out, a page being closed). */
  request(options: { force: boolean; exempt: boolean }): Promise<void>;
  upload(): Promise<UploadCheck>;
}

export interface TabLinkDeps {
  uid: string;
  open(name: string): ChannelLike | null;
  /** The leader's controls, or null in a tab that is not the leader. */
  leader(): LeaderApi | null;
  /** Show the leader's state in this (non-leader) tab. */
  mirror(state: SyncState): void;
  /** The leader's current state, to answer a hello. */
  currentState(): SyncState;
  /** The leader's tab downloaded events for these packs: refresh what this tab shows. */
  onPacks?(packs: string[]): void;
  newId?(): string;
}

export interface TabLink {
  /** "Sync now": run here when leader, else hand to the leader. Resolves when the round covering it finished, or after `waitMs`; true when a leader took it. */
  request(options?: { force?: boolean; exempt?: boolean }, waitMs?: number): Promise<boolean>;
  /** Upload before sign-out: like `request({ force: true })`, bounded by `waitMs`. Never throws. */
  flush(waitMs: number): Promise<void>;
  /** A strict upload of everything, for "remove my data": "not-leader" when no leader answers within `waitMs`. */
  upload(waitMs: number): Promise<UploadCheck>;
  /** The leader tells the other tabs its state. */
  announce(state: SyncState): void;
  /** The leader tells the other tabs which packs a download changed. */
  announcePacks(packs: readonly string[]): void;
  close(): void;
}

const isMessage = (v: unknown): v is Message => typeof v === "object" && v !== null && typeof (v as { t?: unknown }).t === "string";

export function createTabLink(deps: TabLinkDeps): TabLink {
  const channel = deps.open(`learning-os-sync-${deps.uid}`);
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const waiting = new Map<string, (check?: UploadCheck) => void>();

  const onMessage = (event: { data: unknown }): void => {
    const m = event.data;
    if (!isMessage(m)) return;
    const leader = deps.leader();
    if (m.t === "req" && leader) {
      const reply = (check?: UploadCheck) => channel?.postMessage({ t: "done", id: m.id, ...(check ? { check } : {}) } satisfies Message);
      if (m.kind === "upload") void leader.upload().then(reply, () => reply("left-behind"));
      // A tab of an older version sends no `exempt`: for a sign-out flush that means exempt, so it is never held back.
      else void leader.request({ force: m.force, exempt: m.exempt ?? m.kind === "flush" }).then(() => reply(), () => reply());
    } else if (m.t === "done") waiting.get(m.id)?.(m.check);
    else if (m.t === "state" && !leader) deps.mirror(m.state);
    else if (m.t === "packs" && Array.isArray(m.packs)) deps.onPacks?.(boundedPacks(m.packs));
    else if (m.t === "hello" && leader) channel?.postMessage({ t: "state", state: deps.currentState() } satisfies Message);
  };
  channel?.addEventListener("message", onMessage);
  channel?.postMessage({ t: "hello" } satisfies Message);

  /** Ask the leader and wait for its answer, at most `waitMs` (then `undefined`: nobody answered). */
  function ask(kind: "sync" | "flush" | "upload", force: boolean, exempt: boolean, waitMs: number): Promise<{ answered: boolean; check?: UploadCheck }> {
    if (!channel) return Promise.resolve({ answered: false });
    const id = newId();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        waiting.delete(id);
        resolve({ answered: false });
      }, waitMs);
      waiting.set(id, (check) => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve({ answered: true, ...(check ? { check } : {}) });
      });
      channel.postMessage({ t: "req", id, kind, force, exempt } satisfies Message);
    });
  }

  return {
    async request(options = {}, waitMs = 30_000) {
      const leader = deps.leader();
      if (leader) {
        await leader.request({ force: options.force ?? false, exempt: options.exempt ?? false });
        return true;
      }
      return (await ask("sync", options.force ?? false, options.exempt ?? false, waitMs)).answered;
    },
    async flush(waitMs) {
      try {
        const leader = deps.leader();
        if (leader) await Promise.race([leader.request({ force: true, exempt: true }), new Promise<void>((r) => setTimeout(r, waitMs))]);
        else await ask("flush", true, true, waitMs);
      } catch {
        // Never throws: what is left stays on this device for the next sign-in.
      }
    },
    async upload(waitMs) {
      const leader = deps.leader();
      if (leader) return leader.upload();
      const answer = await ask("upload", true, true, waitMs);
      return answer.answered && answer.check ? answer.check : "not-leader";
    },
    announce(state) {
      channel?.postMessage({ t: "state", state } satisfies Message);
    },
    announcePacks(packs) {
      const bounded = boundedPacks(packs);
      if (bounded.length > 0) channel?.postMessage({ t: "packs", packs: bounded } satisfies Message);
    },
    close() {
      channel?.removeEventListener("message", onMessage);
      channel?.close();
      for (const done of waiting.values()) done();
      waiting.clear();
    },
  };
}
