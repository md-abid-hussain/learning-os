// @vitest-environment node
import fc from "fast-check";
import { PackSchema, chunkPack, type Pack } from "@learning-os/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "../../study/lib/fixtures/sample-math-8.json";

/*
 * The pack store against a small in-memory Firestore (no emulator): documents by path, atomic batches, transactions that
 * retry when a document they read changed, a clock, and commits that can be slowed down so they "land later". The emulator
 * tests in tests/rules cover the real rules; these cover what happens when two publishers or a timeout get in each other's way.
 */
interface Ref {
  path: string;
  id: string;
}
const fake = vi.hoisted(() => {
  const docs = new Map<string, { data: Record<string, unknown>; rev: number }>();
  const state = { commitMsPerKb: 0, txGets: 0, clock: 1_000_000, yieldMs: 0, txApplyDelay: 0, txAckDelay: 0 };
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  return { docs, state, sleep, commitBytes: [] as number[] };
});

vi.mock("firebase/firestore", () => {
  const { docs, state, sleep } = fake;
  const FIELD_DELETE = { _methodName: "deleteField" };
  // Each stamp is its own instant, so a draft made again later never has the same stamp as the first one.
  const stamp = () => {
    const at = (state.clock += 1);
    return { toMillis: () => at };
  };
  const ref = (path: string): Ref => ({ path, id: path.split("/").pop()! });
  const snap = (path: string) => {
    const row = docs.get(path);
    return {
      id: path.split("/").pop()!,
      ref: ref(path),
      exists: () => row !== undefined,
      data: () => (row ? structuredClone(row.data) : undefined),
      get: (field: string) => row?.data[field],
    };
  };
  const resolve = (value: unknown) => {
    if (value && typeof value === "object" && (value as { _methodName?: string })._methodName === "serverTimestamp") return stamp();
    return value;
  };
  const write = (path: string, fields: Record<string, unknown>, merge: boolean) => {
    const prior = docs.get(path);
    // The rules: a published version never changes back, and nothing is written into a published version's chunks.
    const denied = () => Object.assign(new Error("denied"), { code: "permission-denied" });
    if (prior && /\/versions\/\d+$/.test(path) && prior.data.status === "published" && fields.status === "draft") throw denied();
    const chunkOf = /^(.*\/versions\/\d+)\/chunks\//.exec(path);
    if (chunkOf && docs.get(chunkOf[1]!)?.data.status === "published") throw denied();
    if (merge && !prior) throw Object.assign(new Error("not found"), { code: "not-found" });
    const next: Record<string, unknown> = merge ? { ...prior!.data } : {};
    for (const [k, v] of Object.entries(fields)) {
      if (v === FIELD_DELETE) delete next[k];
      else next[k] = resolve(v);
    }
    docs.set(path, { data: next, rev: (prior?.rev ?? 0) + 1 });
  };
  // The rules: only a draft version, and the chunks of a draft version, can be deleted.
  const remove = (path: string) => {
    const owner = /^(.*\/versions\/\d+)(\/chunks\/[^/]+)?$/.exec(path);
    if (owner && docs.get(owner[1]!)?.data.status === "published") throw Object.assign(new Error("denied"), { code: "permission-denied" });
    docs.delete(path);
  };
  const tick = () => sleep(state.yieldMs);
  const children = (collectionPath: string) =>
    [...docs.keys()].filter((p) => p.startsWith(`${collectionPath}/`) && !p.slice(collectionPath.length + 1).includes("/"));

  return {
    Bytes: { fromUint8Array: (bytes: Uint8Array) => ({ toUint8Array: () => bytes }) },
    serverTimestamp: () => ({ _methodName: "serverTimestamp" }),
    deleteField: () => FIELD_DELETE,
    doc: (parent: { path?: string } | object, ...segments: string[]) => ref([(parent as { path?: string }).path, ...segments].filter(Boolean).join("/")),
    collection: (parent: { path?: string } | object, ...segments: string[]) => ref([(parent as { path?: string }).path, ...segments].filter(Boolean).join("/")),
    where: (field: string, op: string, value: unknown) => ({ field, op, value }),
    query: (col: Ref, ...filters: { field: string; op: string; value: unknown }[]) => ({ ...col, filters }),
    getDocFromServer: async (r: Ref) => {
      await tick();
      return snap(r.path);
    },
    getDocsFromServer: async (q: Ref & { filters?: { field: string; value: unknown }[] }) => {
      await tick();
      const all = children(q.path).map(snap);
      return { docs: all.filter((d) => (q.filters ?? []).every((f) => d.get(f.field) === f.value)) };
    },
    updateDoc: async (r: Ref, data: Record<string, unknown>) => {
      await tick();
      write(r.path, data, true);
    },
    deleteDoc: async (r: Ref) => {
      await tick();
      remove(r.path);
    },
    writeBatch: () => {
      const ops: (() => void)[] = [];
      let carried = 0;
      return {
        set: (r: Ref, data: Record<string, unknown>) => ((carried += Number(data.bytes ?? 0)), ops.push(() => write(r.path, data, false))),
        update: (r: Ref, data: Record<string, unknown>) => (ops.push(() => write(r.path, data, true))),
        delete: (r: Ref) => (ops.push(() => remove(r.path))),
        commit: async () => {
          await sleep(state.yieldMs + Math.ceil((carried / 1024) * state.commitMsPerKb));
          fake.commitBytes.push(carried);
          for (const op of ops) op();
        },
      };
    },
    runTransaction: async (_db: unknown, fn: (tx: unknown) => Promise<void>) => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const reads = new Map<string, number>();
        const ops: (() => void)[] = [];
          const tx = {
          get: async (r: Ref) => {
            state.txGets += 1;
            await tick();
            reads.set(r.path, docs.get(r.path)?.rev ?? 0);
            return snap(r.path);
          },
          update: (r: Ref, data: Record<string, unknown>) => (ops.push(() => write(r.path, data, true))),
        };
        await fn(tx);
        // txApplyDelay: the commit lands only after this long. txAckDelay: it lands at once, but the answer comes back late.
        await sleep(Math.max(state.yieldMs, state.txApplyDelay));
        if ([...reads].every(([p, rev]) => (docs.get(p)?.rev ?? 0) === rev)) {
          for (const op of ops) op();
          await sleep(state.txAckDelay);
          return;
        }
      }
      throw Object.assign(new Error("aborted"), { code: "aborted" });
    },
  };
});

import { commitTimeoutMs } from "./cloudStore";
import { PackStoreError, TX_CHUNK_LIMITS, listRemotePacks, publishPack, versionChecksum, type PackRepository, type PackStoreDeps } from "./cloudStore";

let W = "w1";
let runNo = 0;
const freshWorkspace = () => (W = `w${(runNo += 1)}`);
const packOf = (extra: Partial<Pack> = {}): Pack => PackSchema.parse({ ...sample, ...extra });

function memoryRepo(initial: Pack[] = []) {
  const rows = new Map<string, { pack: Pack; version: number; origin: "sample" | "cloud" | "local" }>(initial.map((p) => [p.id, { pack: p, version: 1, origin: "local" }]));
  const calls = { get: 0, list: 0 };
  const repo: PackRepository = {
    async get(_w, id) {
      calls.get += 1;
      return rows.get(id) ?? null;
    },
    async list() {
      calls.list += 1;
      return [...rows].map(([packId, r]) => ({ packId, version: r.version, origin: r.origin }));
    },
    async save(_w, pack, options) {
      const p = pack as Pack;
      rows.set(p.id, { pack: p, version: options?.version ?? 1, origin: options?.origin ?? "local" });
    },
    async delete() {},
  };
  return { repo, rows, calls };
}

const depsFor = (uid: string, repo: PackRepository, extra: Partial<PackStoreDeps> = {}): PackStoreDeps => ({ db: {} as never, uid, repo, timeoutMs: 200, adoptWaitMs: 10, ...extra });
const path = (pack: Pack, ...rest: string[]) => ["workspaces", W, "packs", pack.id, ...rest].join("/");

/*
 * Time is the test's, not the machine's. These tests race a publish against timeouts of 60 and 200 ms and delays of a few ms;
 * with real timers a loaded machine (every package's tests starting at once) could run the publish past its own timeout and
 * fail on timing alone. Timers are faked and `drive` advances them one millisecond at a time until the call settles, so the
 * order of events is the same on every run.
 */
async function drive<T>(promise: Promise<T>): Promise<T> {
  let settled = false;
  promise.then(
    () => void (settled = true),
    () => void (settled = true),
  );
  while (!settled) await vi.advanceTimersByTimeAsync(1);
  return promise;
}
const publish = (...args: Parameters<typeof publishPack>) => drive(publishPack(...args));
const listRemote = (...args: Parameters<typeof listRemotePacks>) => drive(listRemotePacks(...args));

afterEach(() => vi.useRealTimers());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  freshWorkspace();
  fake.docs.clear();
  fake.state.clock = 1_000_000;
  fake.state.txApplyDelay = 0;
  fake.state.txAckDelay = 0;
  fake.state.txGets = 0;
  fake.state.commitMsPerKb = 0;
  fake.commitBytes.length = 0;
  fake.state.yieldMs = 0;
});

describe("publishing the same pack from two accounts", () => {
  it("refuses to clear another publisher's draft while it is fresh, and leaves its chunks alone", async () => {
    const pack = packOf();
    const a = memoryRepo([pack]);
    const b = memoryRepo([pack]);
    // A's publish has written its draft and chunks but not committed yet.
    const first = publish(depsFor("ann", a.repo), W, pack.id);
    // Let A write the draft, then run B before A finishes: stop A's final commit by making it slow.
    await first;
    // A is done; now simulate a draft left by A at version 2 that B meets.
    const created = fake.state.clock;
    fake.docs.set(path(pack, "versions", "2"), { data: { version: 2, status: "draft", createdBy: "ann", createdAt: { toMillis: () => created }, chunkIds: [] }, rev: 1 });
    fake.docs.set(path(pack, "versions", "2", "chunks", "ann-0"), { data: { checksum: "x" }, rev: 1 });
    await expect(publish(depsFor("bob", b.repo), W, pack.id)).rejects.toMatchObject({ code: "stale" });
    expect(fake.docs.has(path(pack, "versions", "2", "chunks", "ann-0"))).toBe(true);
    // Left behind for ten minutes: it is abandoned, and B may clear it.
    fake.state.clock += 11 * 60_000;
    await expect(publish(depsFor("bob", b.repo), W, pack.id)).resolves.toMatchObject({ version: 2 });
    expect(fake.docs.has(path(pack, "versions", "2", "chunks", "ann-0"))).toBe(false);
  });

  it("property: whatever the timing, no published version has chunks that disagree with its checksum, and each number is published once", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 6 }), fc.integer({ min: 0, max: 6 }), fc.integer({ min: 0, max: 3 }), fc.boolean(), fc.boolean(), async (delayA, delayB, yieldMs, differentContent, sameAccount) => {
        freshWorkspace();
        fake.docs.clear();
        fake.state.clock = 1_000_000;
        fake.state.yieldMs = yieldMs;
        const packA = packOf();
        const packB = differentContent ? packOf({ title: "Another title for the same pack" }) : packA;
        const a = memoryRepo([packA]);
        const b = memoryRepo([packB]);
        const results = await drive(Promise.allSettled([
          (async () => {
            await fake.sleep(delayA);
            return publish(depsFor("ann", a.repo, { timeoutMs: 2000 }), W, packA.id);
          })(),
          (async () => {
            await fake.sleep(delayB);
            return publish(depsFor(sameAccount ? "ann" : "bob", b.repo, { timeoutMs: 2000 }), W, packB.id);
          })(),
        ]));
        for (const r of results) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(PackStoreError);
        const published = [...fake.docs].filter(([p, d]) => /\/versions\/\d+$/.test(p) && d.data.status === "published");
        const numbers = published.map(([p]) => p.split("/").pop());
        expect(new Set(numbers).size).toBe(numbers.length);
        for (const [p, d] of published) {
          const chunks = [...fake.docs].filter(([c]) => c.startsWith(`${p}/chunks/`));
          const ids = d.data.chunkIds as string[];
          const ordered = ids.map((id) => ({ id, checksum: String(fake.docs.get(`${p}/chunks/${id}`)?.data.checksum) }));
          expect(chunks.length).toBeGreaterThanOrEqual(ids.length);
          expect(await versionChecksum(ordered)).toBe(d.data.checksum);
        }
        // The pack points at a version that is published.
        const root = fake.docs.get(path(packA));
        if (root && (root.data.currentVersion as number) > 0) expect(fake.docs.get(path(packA, "versions", String(root.data.currentVersion)))?.data.status).toBe("published");
      }),
      { numRuns: 25 },
    );
  });
});

describe("the same account publishing from two devices", () => {
  it("does not publish a draft that another run removed and made again", async () => {
    const pack = packOf();
    const a = memoryRepo([pack]);
    const original = fake.docs.set.bind(fake.docs);
    let swapped = false;
    fake.docs.set = (k, v) => {
      // The moment A's draft exists, B replaces it with a draft of its own.
      if (!swapped && k === path(pack, "versions", "1") && v.data.status === "draft") {
        swapped = true;
        const out = original(k, v);
        setTimeout(() => original(k, { data: { ...v.data, createdAt: { toMillis: () => 9_999_999 } }, rev: v.rev + 1 }), 4);
        return out;
      }
      return original(k, v);
    };
    fake.state.yieldMs = 2;
    await expect(publish(depsFor("ann", a.repo, { timeoutMs: 2000 }), W, pack.id)).rejects.toMatchObject({ code: "stale" });
    fake.docs.set = original;
    expect(fake.docs.get(path(pack, "versions", "1"))?.data.status).toBe("draft");
  });
});

describe("the other publisher's draft window runs on the server's clock", () => {
  const seedOtherDraft = (pack: Pack, ageMs: number) => {
    fake.docs.set(path(pack), { data: { title: "t", visibility: "draft", currentVersion: 0, updatedAt: { toMillis: () => 0 } }, rev: 1 });
    const created = fake.state.clock - ageMs;
    fake.docs.set(path(pack, "versions", "1"), { data: { version: 1, status: "draft", createdBy: "bob", createdAt: { toMillis: () => created }, chunkIds: [] }, rev: 1 });
    fake.docs.set(path(pack, "versions", "1", "chunks", "bob-0"), { data: { checksum: "x" }, rev: 1 });
  };

  it("keeps a fresh draft although this device's clock is an hour ahead, and clears an old one although it is an hour behind", async () => {
    const hour = 3_600_000;
    const real = Date.now;
    try {
      Date.now = () => real() + 2 * hour;
      const fresh = packOf();
      seedOtherDraft(fresh, 60_000);
      await expect(publish(depsFor("ann", memoryRepo([fresh]).repo), W, fresh.id)).rejects.toMatchObject({ code: "stale" });
      expect(fake.docs.has(path(fresh, "versions", "1", "chunks", "bob-0"))).toBe(true);

      fake.docs.clear();
      Date.now = () => real() - 2 * hour;
      const old = packOf();
      seedOtherDraft(old, 30 * 60_000);
      await expect(publish(depsFor("ann", memoryRepo([old]).repo), W, old.id)).resolves.toMatchObject({ version: 1 });
      expect(fake.docs.has(path(old, "versions", "1", "chunks", "bob-0"))).toBe(false);
    } finally {
      Date.now = real;
    }
  });

  it("clears a draft under a pack that no longer exists, since no live publish leaves one", async () => {
    const pack = packOf();
    seedOtherDraft(pack, 60_000);
    fake.docs.delete(path(pack));
    await expect(publish(depsFor("ann", memoryRepo([pack]).repo), W, pack.id)).resolves.toMatchObject({ version: 1 });
    expect(fake.docs.has(path(pack, "versions", "1", "chunks", "bob-0"))).toBe(false);
  });

  it("keeps the draft when the server's time cannot be had", async () => {
    const pack = packOf();
    seedOtherDraft(pack, 60 * 60_000);
    // No way to read the server clock: the probe write on the pack fails.
    const original = fake.docs.set.bind(fake.docs);
    fake.docs.set = (k, v) => {
      if (k === path(pack) && v.data.updatedAt !== undefined && (v.data.updatedAt as { toMillis: () => number }).toMillis() > 0) throw new Error("offline");
      return original(k, v);
    };
    try {
      await expect(publish(depsFor("ann", memoryRepo([pack]).repo), W, pack.id)).rejects.toMatchObject({ code: "stale" });
    } finally {
      fake.docs.set = original;
    }
    expect(fake.docs.has(path(pack, "versions", "1", "chunks", "bob-0"))).toBe(true);
  });
});

describe("a draft whose chunks were cleared by another run", () => {
  it("is not published, even though its version document is still there", async () => {
    const pack = packOf();
    const repo = memoryRepo([pack]);
    const original = fake.docs.set.bind(fake.docs);
    let done = false;
    fake.docs.set = (k, v) => {
      const out = original(k, v);
      if (!done && k === path(pack, "versions", "1") && v.data.status === "draft") {
        done = true;
        // Draft cleanup by another run deletes chunks first and the version document last.
        setTimeout(() => {
          for (const key of [...fake.docs.keys()]) if (key.startsWith(path(pack, "versions", "1", "chunks") + "/")) fake.docs.delete(key);
        }, 4);
      }
      return out;
    };
    fake.state.yieldMs = 2;
    await expect(publish(depsFor("ann", repo.repo, { timeoutMs: 2000 }), W, pack.id)).rejects.toMatchObject({ code: "stale" });
    fake.docs.set = original;
    expect(fake.docs.get(path(pack, "versions", "1"))?.data.status).toBe("draft");
  });
});

describe("uploading a large pack", () => {
  const bigPack = (questions: number): Pack => {
    const base = packOf();
    const concept = base.concepts[0]!;
    return PackSchema.parse({
      ...base,
      id: "big-pack",
      concepts: [{ ...concept, prerequisites: [] }],
      workedExamples: [],
      diagrams: [],
      questions: Array.from({ length: questions }, (_, i) => ({ id: `q${i}`, conceptIds: [concept.id], type: "numeric", stem: `Question ${i}. ${"x".repeat(1100)}`, answer: "4", hintLadder: [] })),
    });
  };

  it("sends a pack of several MiB in commits of about 1 MiB, not one big one", async () => {
    const pack = bigPack(3000);
    const repo = memoryRepo([pack]);
    await publish(depsFor("ann", repo.repo), W, pack.id);
    expect(fake.commitBytes.length).toBeGreaterThanOrEqual(4);
    for (const carried of fake.commitBytes) expect(carried).toBeLessThanOrEqual(1024 * 1024 + 900 * 1024);
  });

  it("gives a commit more time the more it carries, so a slow upload does not fail the publish", async () => {
    const pack = bigPack(3000);
    const repo = memoryRepo([pack]);
    // 0.5 ms per KiB: a 1 MiB commit takes about 0.5 s here, over the 200 ms base, but inside what its size earns.
    fake.state.commitMsPerKb = 0.5;
    await expect(publish(depsFor("ann", repo.repo, { timeoutMs: 200 }), W, pack.id)).resolves.toMatchObject({ version: 1 });
  });

  it("counts 20 s per MiB on top of the base", () => {
    expect(commitTimeoutMs(30_000, 0)).toBe(30_000);
    expect(commitTimeoutMs(30_000, 1024 * 1024)).toBe(50_000);
  });
});

describe("how a publish checks its chunks, by pack size", () => {
  const chunkCount = (pack: Pack) => chunkPack(pack).length;

  it("re-reads every chunk inside the transaction up to the limit, and reads them just before it above the limit", async () => {
    const pack = packOf();
    const n = chunkCount(pack);
    expect(n).toBeGreaterThan(1);
    const big = { chunks: 1000, bytes: Number.MAX_SAFE_INTEGER };

    await publish(depsFor("ann", memoryRepo([pack]).repo, { txLimits: { ...big, chunks: n } }), W, pack.id);
    // draft + pack + one read per chunk
    expect(fake.state.txGets).toBe(2 + n);

    fake.docs.clear();
    fake.state.txGets = 0;
    await publish(depsFor("ann", memoryRepo([pack]).repo, { txLimits: { ...big, chunks: n - 1 } }), W, pack.id);
    expect(fake.state.txGets).toBe(2);

    fake.docs.clear();
    fake.state.txGets = 0;
    await publish(depsFor("ann", memoryRepo([pack]).repo, { txLimits: { chunks: 1000, bytes: 1 } }), W, pack.id);
    expect(fake.state.txGets).toBe(2);
  });

  it("still refuses a draft whose chunks were cleared when the pack is above the transaction limit", async () => {
    const pack = packOf();
    const repo = memoryRepo([pack]);
    const original = fake.docs.set.bind(fake.docs);
    let done = false;
    fake.docs.set = (k, v) => {
      const out = original(k, v);
      if (!done && k === path(pack, "versions", "1") && v.data.status === "draft") {
        done = true;
        setTimeout(() => {
          for (const key of [...fake.docs.keys()]) if (key.startsWith(path(pack, "versions", "1", "chunks") + "/")) fake.docs.delete(key);
        }, 4);
      }
      return out;
    };
    fake.state.yieldMs = 2;
    await expect(publish(depsFor("ann", repo.repo, { timeoutMs: 2000, txLimits: { chunks: 0, bytes: 0 } }), W, pack.id)).rejects.toMatchObject({ code: "stale" });
    fake.docs.set = original;
  });

  it("the largest pack the builder makes stays inside the limits", () => {
    // 60 concepts (the builder's maximum), each with about 30 KB of section and 30 KB of diagram, in chunks of up to 900 KB.
    const worstBytes = 60 * (30 + 30) * 1024;
    const chunks = Math.ceil(worstBytes / (900 * 1024)) + 4; // one partly filled chunk per kind
    expect(chunks).toBeLessThanOrEqual(TX_CHUNK_LIMITS.chunks);
    expect(worstBytes).toBeLessThanOrEqual(TX_CHUNK_LIMITS.bytes);
  });
});

describe("a publish commit that times out", () => {
  it("adopts the version when the commit landed but the answer was late, and saves it locally", async () => {
    const pack = packOf();
    const repo = memoryRepo([pack]);
    fake.state.txAckDelay = 150;
    const result = await publish(depsFor("ann", repo.repo, { timeoutMs: 60 }), W, pack.id);
    expect(result).toMatchObject({ version: 1, localSaved: true });
    expect(fake.docs.get(path(pack, "versions", "1"))?.data.status).toBe("published");
    expect(repo.rows.get(pack.id)).toMatchObject({ version: 1, origin: "cloud" });
  });

  it("reports the timeout when the commit has not landed, and the retry removes its own draft and succeeds", async () => {
    const pack = packOf();
    const repo = memoryRepo([pack]);
    fake.state.txApplyDelay = 400;
    await expect(publish(depsFor("ann", repo.repo, { timeoutMs: 60, adoptWaitMs: 5 }), W, pack.id)).rejects.toMatchObject({ code: "offline", timedOut: true });
    expect(fake.docs.get(path(pack, "versions", "1"))?.data.status).toBe("draft");
    fake.state.txApplyDelay = 0;
    await expect(publish(depsFor("ann", repo.repo), W, pack.id)).resolves.toMatchObject({ version: 1 });
    // The first commit lands late: it finds its draft gone or already published, and changes nothing.
    await drive(fake.sleep(450));
    expect(fake.docs.get(path(pack, "versions", "1"))?.data.status).toBe("published");
    expect(fake.docs.get(path(pack))?.data.currentVersion).toBe(1);
  });

  it("keeps looking after a timeout, so a commit that lands a little later is adopted and not published twice", async () => {
    const pack = packOf();
    const repo = memoryRepo([pack]);
    // Lands at 100 ms; the timeout is 60 ms and the looks come at 0, +60 and +180 ms after it.
    fake.state.txApplyDelay = 100;
    const result = await publish(depsFor("ann", repo.repo, { timeoutMs: 60, adoptWaitMs: 60 }), W, pack.id);
    expect(result).toMatchObject({ version: 1 });
    const versions = [...fake.docs.keys()].filter((k) => /\/versions\/\d+$/.test(k));
    expect(versions).toHaveLength(1);
  });

  it("does not adopt a version published by someone else with other content", async () => {
    const pack = packOf();
    const repo = memoryRepo([pack]);
    fake.state.txApplyDelay = 200;
    setTimeout(() => {
      fake.docs.set(path(pack, "versions", "1"), { data: { version: 1, status: "published", createdBy: "bob", checksum: "f".repeat(64) }, rev: 99 });
    }, 20);
    await expect(publish(depsFor("ann", repo.repo, { timeoutMs: 60 }), W, pack.id)).rejects.toBeInstanceOf(PackStoreError);
  });
});

describe("the version keeps what the pack was called", () => {
  it("stores title, level and language in the version", async () => {
    const pack = packOf();
    const repo = memoryRepo([pack]);
    await publish(depsFor("ann", repo.repo), W, pack.id);
    expect(fake.docs.get(path(pack, "versions", "1"))?.data).toMatchObject({ title: pack.title, level: pack.level, language: pack.language });
  });
});

describe("listRemotePacks", () => {
  it("reads the device's packs once, however many are on the server", async () => {
    const packs = ["p1", "p2", "p3", "p4"].map((id) => packOf({ id }));
    for (const p of packs) {
      fake.docs.set(path(p), { data: { title: p.title, level: p.level, currentVersion: 2, visibility: "published" }, rev: 1 });
    }
    const repo = memoryRepo([packs[0]!]);
    repo.rows.set("p1", { pack: packs[0]!, version: 2, origin: "cloud" });
    const list = await listRemote(depsFor("lena", repo.repo), W);
    expect(list.map((r) => [r.packId, r.status])).toEqual([
      ["p1", "current"],
      ["p2", "new"],
      ["p3", "new"],
      ["p4", "new"],
    ].sort((x, y) => (packs.find((p) => p.id === x[0])!.title.localeCompare(packs.find((p) => p.id === y[0])!.title) || String(x[0]).localeCompare(String(y[0])))));
    expect(repo.calls.list).toBe(1);
    expect(repo.calls.get).toBe(0);
  });
});
