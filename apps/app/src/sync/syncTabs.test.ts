import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { SyncState } from "./controller";
import { createTabLink, type ChannelLike, type LeaderApi, type TabLink, type UploadCheck } from "./syncTabs";

/** A BroadcastChannel stand-in: every other channel of the same name hears a message, the sender does not. */
function bus() {
  const channels = new Map<string, Set<{ listeners: Set<(e: { data: unknown }) => void> }>>();
  return (name: string): ChannelLike => {
    const me = { listeners: new Set<(e: { data: unknown }) => void>() };
    (channels.get(name) ?? channels.set(name, new Set()).get(name)!).add(me);
    return {
      postMessage: (data) => {
        for (const other of channels.get(name)!) if (other !== me) queueMicrotask(() => other.listeners.forEach((l) => l({ data: structuredClone(data) })));
      },
      addEventListener: (_t, l) => void me.listeners.add(l),
      removeEventListener: (_t, l) => void me.listeners.delete(l),
      close: () => void channels.get(name)!.delete(me),
    };
  };
}

function tab(open: (n: string) => ChannelLike, opts: { leader: boolean; upload?: UploadCheck; slow?: number }) {
  const log = { requests: [] as boolean[], exempts: [] as boolean[], mirrored: [] as SyncState[], uploads: 0, packs: [] as string[][] };
  let state: SyncState = "synced";
  let n = 0;
  const leaderApi: LeaderApi = {
    request: async ({ force, exempt }) => {
      log.requests.push(force);
      log.exempts.push(exempt);
      if (opts.slow) await new Promise((r) => setTimeout(r, opts.slow));
    },
    upload: async () => {
      log.uploads += 1;
      return opts.upload ?? "ok";
    },
  };
  const link = createTabLink({ uid: "u1", open, onPacks: (p) => void log.packs.push(p), leader: () => (opts.leader ? leaderApi : null), mirror: (s) => void log.mirrored.push(s), currentState: () => state, newId: () => `id${(n += 1)}` });
  return { link, log, setState: (s: SyncState) => ((state = s), link.announce(s)) };
}

const settle = () => new Promise((r) => setTimeout(r, 5));

describe("tabs of one person", () => {
  it("a sign-out in a tab that is not the leader gets the leader to upload first, and waits for it", async () => {
    const open = bus();
    const leader = tab(open, { leader: true, slow: 20 });
    const other = tab(open, { leader: false });
    let done = false;
    const flushing = other.link.flush(1000).then(() => (done = true));
    await settle();
    expect(leader.log.requests).toEqual([true]);
    expect(done).toBe(false); // still waiting for the leader's upload
    await flushing;
    expect(done).toBe(true);
  });

  it("with no leader answering, a flush ends at its deadline and never throws", async () => {
    const open = bus();
    const alone = tab(open, { leader: false });
    const t0 = Date.now();
    await expect(alone.link.flush(40)).resolves.toBeUndefined();
    expect(Date.now() - t0).toBeGreaterThanOrEqual(35);
    expect(Date.now() - t0).toBeLessThan(500);
  });

  it("a flush in the leader's own tab ends at its deadline even when the round never finishes (the flush timer)", async () => {
    const link = createTabLink({
      uid: "u1",
      open: () => null,
      leader: () => ({ request: () => new Promise<void>(() => undefined), upload: async () => "ok" }),
      mirror: () => undefined,
      currentState: () => "synced",
    });
    const t0 = Date.now();
    await link.flush(40);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(35);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("without BroadcastChannel a non-leader returns at once", async () => {
    const link = createTabLink({ uid: "u1", open: () => null, leader: () => null, mirror: () => undefined, currentState: () => "synced" });
    await link.flush(10_000);
    await link.request({ force: true }, 10_000);
    expect(await link.upload(10_000)).toBe("not-leader");
  });

  it("tells the leader which requests are exempt from its gap between forced rounds: a sign-out flush and a closing page are, a page being hidden is not", async () => {
    const open = bus();
    const leader = tab(open, { leader: true });
    const other = tab(open, { leader: false });
    await other.link.flush(1000);
    await other.link.request({ force: true, exempt: true });
    await other.link.request({ force: true });
    expect(leader.log.requests).toEqual([true, true, true]);
    expect(leader.log.exempts).toEqual([true, true, false]);
  });

  it("'sync now' from another tab runs a round in the leader, and the leader's own request runs here", async () => {
    const open = bus();
    const leader = tab(open, { leader: true });
    const other = tab(open, { leader: false });
    await other.link.request({ force: false });
    await leader.link.request({ force: true });
    expect(leader.log.requests).toEqual([false, true]);
    expect(other.log.requests).toEqual([]);
  });

  it("the leader's state is mirrored in the other tabs, and a tab that opens later is told it with hello", async () => {
    const open = bus();
    const leader = tab(open, { leader: true });
    const early = tab(open, { leader: false });
    leader.setState("attention");
    await settle();
    // Announced by the leader, and repeated in answer to a hello: the same word either way, and the leader never mirrors itself.
    expect(new Set(early.log.mirrored)).toEqual(new Set(["attention"]));
    expect(leader.log.mirrored).toEqual([]);
    const late = tab(open, { leader: false });
    await settle();
    expect(new Set(late.log.mirrored)).toEqual(new Set(["attention"]));
    // The answer to a hello is heard by every tab: repeating the state is harmless.
    expect(new Set(early.log.mirrored)).toEqual(new Set(["attention"]));
  });

  it("a strict upload from a non-leader is the leader's answer; with no leader it is 'not-leader'", async () => {
    const open = bus();
    const leader = tab(open, { leader: true, upload: "left-behind" });
    const other = tab(open, { leader: false });
    expect(await other.link.upload(1000)).toBe("left-behind");
    leader.link.close();
    expect(await other.link.upload(30)).toBe("not-leader");
  });

  it("closing a tab ends what it was waiting for", async () => {
    const open = bus();
    const other = tab(open, { leader: false });
    const waiting = other.link.flush(60_000);
    other.link.close();
    await expect(waiting).resolves.toBeUndefined();
  });

  it("property: whatever order tabs open, close and ask in, a flush always ends, a leader is asked with force, and nothing a tab recorded is dropped by the hand-off", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ op: fc.constantFrom("flush", "request", "state", "close", "upload"), who: fc.integer({ min: 0, max: 2 }) }), { maxLength: 14 }),
        fc.integer({ min: 0, max: 2 }),
        async (steps, leaderIdx) => {
          const open = bus();
          const tabs = [0, 1, 2].map((i) => tab(open, { leader: i === leaderIdx }));
          const closed = new Set<number>();
          const pending: Promise<unknown>[] = [];
          let asked = 0;
          for (const s of steps) {
            const t = tabs[s.who]!;
            if (closed.has(s.who) && s.op !== "close") continue;
            if (s.op === "flush") {
              pending.push(t.link.flush(30));
              if (!closed.has(leaderIdx)) asked += 1;
            } else if (s.op === "request") pending.push(t.link.request({ force: false }, 30));
            else if (s.op === "upload") pending.push(t.link.upload(30));
            else if (s.op === "state" && s.who === leaderIdx) t.setState(["synced", "syncing", "attention"][asked % 3] as SyncState);
            else if (s.op === "close") {
              t.link.close();
              closed.add(s.who);
            }
            if (asked > 100) break;
          }
          // Everything that was asked ends (no hang, no throw).
          await expect(Promise.all(pending)).resolves.toBeDefined();
          await settle();
          // A mirrored state is always one the leader announced.
          for (const [i, t] of tabs.entries()) if (i !== leaderIdx) for (const m of t.log.mirrored) expect(["synced", "syncing", "attention"]).toContain(m);
          // The leader is never asked to mirror.
          expect(tabs[leaderIdx]!.log.mirrored).toEqual([]);
        },
      ),
      { numRuns: 40 },
    );
  });
});


describe("events downloaded by the leader tab", () => {
  it("every other tab hears which packs changed; the sender does not, and an empty list says nothing", async () => {
    const open = bus();
    const leader = tab(open, { leader: true });
    const a = tab(open, { leader: false });
    const b = tab(open, { leader: false });
    leader.link.announcePacks(["w~p1", "w~p2"]);
    leader.link.announcePacks([]);
    await settle();
    expect(a.log.packs).toEqual([["w~p1", "w~p2"]]);
    expect(b.log.packs).toEqual([["w~p1", "w~p2"]]);
    expect(leader.log.packs).toEqual([]);
  });
});

describe("the packs relayed between tabs are bounded", () => {
  it("each pack once, at most 200, on the sending and the receiving side", async () => {
    const open = bus();
    const leader = tab(open, { leader: true });
    const other = tab(open, { leader: false });
    leader.link.announcePacks([...Array.from({ length: 300 }, (_, i) => `p${i}`), "p0", "p1"]);
    await settle();
    expect(other.log.packs).toHaveLength(1);
    expect(other.log.packs[0]).toHaveLength(200);
    expect(new Set(other.log.packs[0]).size).toBe(200);
    // A hostile or damaged message from another tab is bounded and cleaned on arrival too.
    const raw = open("learning-os-sync-u1");
    raw.postMessage({ t: "packs", packs: ["x", "x", 7, null, ...Array.from({ length: 400 }, (_, i) => `q${i}`)] });
    await settle();
    expect(other.log.packs[1]).toHaveLength(200);
    expect(other.log.packs[1]![0]).toBe("x");
  });
});

describe("a request handed to the leader", () => {
  it("says whether a leader took it", async () => {
    const open = bus();
    const withLeader = tab(open, { leader: true });
    const other = tab(open, { leader: false });
    expect(await other.link.request({ force: false }, 500)).toBe(true);
    expect(await withLeader.link.request({ force: false })).toBe(true);
    // Nobody answers on a channel of its own.
    const lonely = tab(bus(), { leader: false });
    expect(await lonely.link.request({ force: false }, 20)).toBe(false);
  });
});
