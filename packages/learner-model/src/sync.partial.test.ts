import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MemoryEventStore, MemorySnapshotStore, MemorySyncTransport } from "./memory";
import type { DownloadResult, SessionBatch, SyncTransport } from "./storage";
import { recordEvent, syncOnce, type SyncDeps } from "./sync";
import { MIN, T0 } from "./test-utils";

/**
 * A transport that pages like the Firestore one: at most `pageCap` pages of `pageSize` sessions per call (then
 * `hasMore`), and a call can fail on page `failPage` (returning what came before, with `error`).
 */
class PagedTransport extends MemorySyncTransport implements SyncTransport {
  pageSize = 2;
  pageCap = 2;
  failPage: number | null = null;
  async downloadSessions(cursor: string | null): Promise<DownloadResult> {
    const all = this.sessions;
    let at = cursor === null ? 0 : Number(cursor);
    const sessions: SessionBatch[] = [];
    for (let page = 0; page < this.pageCap; page++) {
      if (this.failPage === page) return { sessions, cursor: String(at), error: new Error("page failed") };
      const chunk = all.slice(at, at + this.pageSize);
      sessions.push(...chunk);
      at += chunk.length;
      if (chunk.length < this.pageSize) return { sessions, cursor: String(at) };
    }
    return { sessions, cursor: String(at), hasMore: at < all.length };
  }
}

function device(id: string, transport: SyncTransport) {
  const store = new MemoryEventStore();
  let now = T0;
  const clock = { now: () => now };
  let n = 0;
  const deps: SyncDeps = { store, snapshots: new MemorySnapshotStore(), transport, clock };
  return {
    store,
    deps,
    advance: (ms: number) => (now += ms),
    record: (packId: string) =>
      recordEvent({ store, clock, deviceId: id, newId: () => `${id}-${++n}` }, { packId, conceptId: "c1", type: "explained" }),
    sync: () => syncOnce(deps, { force: true }),
  };
}

async function seed(transport: PagedTransport, sessions: number) {
  const a = device("a", transport);
  for (let i = 0; i < sessions; i++) {
    a.advance(3 * 60 * MIN); // far apart: every event is its own session
    await a.record("pack1");
    await a.sync();
  }
  return transport.sessions.length;
}

describe("a download that stops at the page cap or fails part-way", () => {
  it("writes no summary from a partial download, then catches up", async () => {
    const t = new PagedTransport();
    const total = await seed(t, 7);
    t.summaries.clear();
    const b = device("b", t);
    const first = await b.sync();
    expect(first.downloadIncomplete).toBe(true);
    expect(first.downloadedEvents).toBe(4);
    expect(first.summariesWritten).toEqual([]);
    expect(t.summaries.size).toBe(0);
    let rounds = 0;
    let last = first;
    while (last.downloadIncomplete && rounds++ < 10) last = await b.sync();
    expect(last.summariesWritten).toEqual(["pack1"]);
    expect(t.summaries.has("pack1")).toBe(true);
    expect((await b.store.readAll("pack1")).length).toBe(total);
  });

  it("keeps the pages before a failed page, and the cursor stops there", async () => {
    const t = new PagedTransport();
    await seed(t, 6);
    t.failPage = 1;
    const b = device("b", t);
    const r = await b.sync();
    expect(r.downloadError).toBeDefined();
    expect(r.downloadedEvents).toBe(2);
    expect(await b.store.getCursor()).toBe("2");
    expect(r.summariesWritten).toEqual([]);
  });

  it("property: any paging and failure pattern converges to the full log, the cursor never passes undelivered sessions", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 3 }),
        fc.array(fc.option(fc.integer({ min: 0, max: 2 }), { nil: null }), { minLength: 1, maxLength: 8 }),
        async (sessions, pageSize, pageCap, failures) => {
          const t = new PagedTransport();
          t.pageSize = pageSize;
          t.pageCap = pageCap;
          await seed(t, sessions);
          t.summaries.clear();
          const b = device("b", t);
          for (const failPage of failures) {
            t.failPage = failPage;
            await b.sync();
            const cursor = Number((await b.store.getCursor()) ?? 0);
            expect((await b.store.readAll("pack1")).length).toBe(cursor); // one event per session: stored == cursor
            expect(cursor).toBeLessThanOrEqual(sessions);
            if (cursor < sessions) expect(t.summaries.size).toBe(0);
          }
          t.failPage = null;
          for (let i = 0; i < sessions + 2; i++) await b.sync();
          expect((await b.store.readAll("pack1")).length).toBe(sessions);
          if (sessions > 0) expect(t.summaries.has("pack1")).toBe(true);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("uploads", () => {
  it("stops after the first timeout instead of waiting out every session", async () => {
    const t = new MemorySyncTransport();
    const a = device("a", t);
    for (let i = 0; i < 3; i++) {
      a.advance(3 * 60 * MIN);
      await a.record("pack1");
    }
    let calls = 0;
    t.uploadSession = async () => {
      calls += 1;
      throw Object.assign(new Error("slow"), { code: "timeout" });
    };
    const r = await a.sync();
    expect(calls).toBe(1);
    expect(r.uploadStoppedEarly).toBe(true);
    expect(r.failedSessions).toHaveLength(1);
  });
});
