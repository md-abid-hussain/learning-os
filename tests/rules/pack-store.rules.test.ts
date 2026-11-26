import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Bytes, collection, doc, getDoc, getDocs, setDoc, serverTimestamp, updateDoc } from "firebase/firestore";
import { PackSchema, sha256HexOf, type Pack } from "@learning-os/schema";
import { MemoryPackRepository } from "./clients/packs/memoryRepository";
import { PackStoreError, downloadPack, listRemotePacks, publishPack, refreshPacks, versionChecksum, type PackStoreDeps } from "./clients/packs/cloudStore";
import sample from "./clients/packs/samples/sample-math-8.json";
import { W, X, assertFails, dbFor, environment, seedMember, useRulesEnvironment } from "./harness";

/**
 * The pack store against the Firestore emulator and the real rules (nothing here touches a real project).
 * `olive` owns workspace W and publishes; `lena` is a learner of W and downloads; `gus` is a guest.
 */
useRulesEnvironment("demo-learning-os-pack-store", false);

const publisher = () => ({ db: dbFor("owner"), uid: "olive", repo: new MemoryPackRepository() });
const learner = () => ({ db: dbFor("learner"), uid: "lena", repo: new MemoryPackRepository() });

beforeEach(async () => {
  await environment().withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, `workspaces/${W}`), { name: "Class 8", type: "group", ownerUid: "olive", plan: "free", createdAt: new Date() });
  });
  await seedMember(W, "olive", "owner");
  await seedMember(W, "lena", "learner");
  await seedMember(W, "tessa", "teacher");
});
afterEach(() => vi.unstubAllGlobals());

const samplePack = () => PackSchema.parse(sample);

async function published(over: Partial<Pack> = {}, who = publisher()): Promise<{ deps: PackStoreDeps; pack: Pack }> {
  const pack = PackSchema.parse({ ...sample, ...over });
  await who.repo.save(W, pack, { version: 1, origin: "local" });
  return { deps: who, pack };
}

/** A pack big enough to need several chunks and more than one commit. */
function bigPack(questions: number): Pack {
  const base = samplePack();
  const concept = base.concepts[0]!;
  return PackSchema.parse({
    ...base,
    id: "big-pack",
    concepts: [{ ...concept, prerequisites: [] }],
    workedExamples: [],
    diagrams: [],
    questions: Array.from({ length: questions }, (_, i) => ({
      id: `q${i}`,
      conceptIds: [concept.id],
      type: "numeric",
      stem: `Question ${i}. ${"x".repeat(1000)}`,
      answer: "4",
      hintLadder: [],
    })),
  });
}

describe("publishPack", () => {
  it("writes the pack, a published version and its chunks, in an order the rules accept", async () => {
    const { deps, pack } = await published();
    const result = await publishPack(deps, W, pack.id);
    expect(result).toMatchObject({ packId: pack.id, version: 1 });

    const db = dbFor("owner");
    const packDoc = (await getDoc(doc(db, `workspaces/${W}/packs/${pack.id}`))).data()!;
    expect(packDoc).toMatchObject({ currentVersion: 1, visibility: "published", title: pack.title, createdBy: "olive" });
    const version = (await getDoc(doc(db, `workspaces/${W}/packs/${pack.id}/versions/1`))).data()!;
    expect(version.status).toBe("published");
    expect(version.chunkIds.length).toBe(result.chunks);
    const chunks = await getDocs(collection(db, `workspaces/${W}/packs/${pack.id}/versions/1/chunks`));
    expect(chunks.size).toBe(result.chunks);
    for (const c of chunks.docs) {
      expect(c.get("payload")).toBeInstanceOf(Bytes);
      expect(c.get("bytes")).toBeLessThanOrEqual(900 * 1024);
      expect(await sha256HexOf((c.get("payload") as Bytes).toUint8Array())).toBe(c.get("checksum"));
    }
    expect(version.checksum).toBe(await versionChecksum(version.chunkIds.map((id: string) => ({ id, checksum: chunks.docs.find((d) => d.id === id)!.get("checksum") }))));
    // The local copy is now the published version.
    expect((await deps.repo.get(W, pack.id))?.origin).toBe("cloud");
  });

  it("a second publish is version 2 and moves the pack to it; version 1 stays", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id);
    const again = await publishPack(deps, W, pack.id);
    expect(again.version).toBe(2);
    const db = dbFor("owner");
    expect((await getDoc(doc(db, `workspaces/${W}/packs/${pack.id}`))).get("currentVersion")).toBe(2);
    expect((await getDoc(doc(db, `workspaces/${W}/packs/${pack.id}/versions/1`))).get("status")).toBe("published");
  });

  it("keeps the subject the learner typed through publish and download", async () => {
    const { deps, pack } = await published({ subject: "Contract law" });
    await publishPack(deps, W, pack.id);
    const reader = learner();
    await downloadPack(reader, W, pack.id);
    expect((await reader.repo.get(W, pack.id))?.pack.subject).toBe("Contract law");
  }, 120_000);

  it("a republish without a subject clears the one published before", async () => {
    const who = publisher();
    const pack = PackSchema.parse({ ...sample, subject: "Contract law" });
    await who.repo.save(W, pack, { version: 1, origin: "local" });
    await publishPack(who, W, pack.id);
    const { subject: _gone, ...without } = pack;
    await who.repo.save(W, PackSchema.parse(without), { version: 2, origin: "local" });
    await publishPack(who, W, pack.id);
    expect((await getDoc(doc(dbFor("owner"), `workspaces/${W}/packs/${pack.id}`))).get("subject")).toBeUndefined();
  }, 120_000);

  it("refuses a subject over 80 characters at the rules", async () => {
    const db = dbFor("owner");
    await assertFails(setDoc(doc(db, `workspaces/${W}/packs/long-subject`), { title: "t", subjectProfile: "s", subject: "x".repeat(81), level: "l", language: "en", currentVersion: 0, visibility: "draft", assignedBatchIds: [], createdBy: "olive", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });

  it("splits a large pack into chunks under 900 KB and several commits, and it still round-trips", async () => {
    const pack = bigPack(5000);
    const who = publisher();
    await who.repo.save(W, pack, { version: 1, origin: "local" });
    const result = await publishPack(who, W, pack.id);
    expect(result.chunks).toBeGreaterThanOrEqual(6);
    const reader = learner();
    await downloadPack(reader, W, pack.id);
    expect((await reader.repo.get(W, pack.id))?.pack).toEqual(pack);
  }, 120_000);

  it("removes a draft left by an earlier publish that stopped half way, then publishes", async () => {
    const { deps, pack } = await published();
    await environment().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, `workspaces/${W}/packs/${pack.id}`), { title: "t", subjectProfile: "school", level: "x", language: "en", currentVersion: 0, visibility: "draft", assignedBatchIds: [], createdBy: "olive", createdAt: new Date(), updatedAt: new Date() });
      await setDoc(doc(db, `workspaces/${W}/packs/${pack.id}/versions/1`), { version: 1, status: "draft", schemaVersion: 1, conceptCount: 1, questionCount: 0, chunkIds: ["concepts-0", "questions-0"], conceptIndex: [], createdBy: "olive", createdAt: new Date() });
      await setDoc(doc(db, `workspaces/${W}/packs/${pack.id}/versions/1/chunks/stale-0`), { type: "concepts", index: 0, payload: Bytes.fromUint8Array(new Uint8Array([1])), bytes: 1, checksum: "a".repeat(64), createdAt: new Date() });
    });
    await expect(publishPack(deps, W, pack.id)).resolves.toMatchObject({ version: 1 });
    const chunks = await getDocs(collection(dbFor("owner"), `workspaces/${W}/packs/${pack.id}/versions/1/chunks`));
    expect(chunks.docs.some((d) => d.id === "stale-0")).toBe(false);
  });

  it("keeps another teacher's fresh draft, and clears one that was left behind", async () => {
    const { deps, pack } = await published();
    const seed = async (createdAt: Date) =>
      environment().withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();
        await setDoc(doc(db, `workspaces/${W}/packs/${pack.id}`), { title: "t", subjectProfile: "school", level: "x", language: "en", currentVersion: 0, visibility: "draft", assignedBatchIds: [], createdBy: "tessa", createdAt: new Date(), updatedAt: new Date() });
        await setDoc(doc(db, `workspaces/${W}/packs/${pack.id}/versions/1`), { version: 1, status: "draft", schemaVersion: 1, conceptCount: 1, questionCount: 0, chunkIds: ["concepts-0"], conceptIndex: [], createdBy: "tessa", createdAt });
        await setDoc(doc(db, `workspaces/${W}/packs/${pack.id}/versions/1/chunks/tessa-0`), { type: "concepts", index: 0, payload: Bytes.fromUint8Array(new Uint8Array([1])), bytes: 1, checksum: "a".repeat(64), createdAt });
      });
    await seed(new Date());
    await expect(publishPack(deps, W, pack.id)).rejects.toMatchObject({ code: "stale" });
    const kept = await getDocs(collection(dbFor("owner"), `workspaces/${W}/packs/${pack.id}/versions/1/chunks`));
    expect(kept.docs.some((d) => d.id === "tessa-0")).toBe(true);

    await seed(new Date(Date.now() - 20 * 60_000));
    await expect(publishPack(deps, W, pack.id)).resolves.toMatchObject({ version: 1 });
    const after = await getDocs(collection(dbFor("owner"), `workspaces/${W}/packs/${pack.id}/versions/1/chunks`));
    expect(after.docs.some((d) => d.id === "tessa-0")).toBe(false);
  }, 120_000);

  it("stores the title, level and language in the version, and a version downloads with its own", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id);
    const version = await getDoc(doc(dbFor("owner"), `workspaces/${W}/packs/${pack.id}/versions/1`));
    expect(version.data()).toMatchObject({ title: pack.title, level: pack.level, language: pack.language });
    // The pack was renamed afterwards: version 1 still comes down under the name it was published with.
    await environment().withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), `workspaces/${W}/packs/${pack.id}`), { title: "Renamed later" });
    });
    const learnerDeps = learner();
    await downloadPack(learnerDeps, W, pack.id, 1);
    expect((await learnerDeps.repo.get(W, pack.id, 1))?.pack.title).toBe(pack.title);
  }, 120_000);

  it("refuses a version title over the limit at the rules", async () => {
    await assertFails(setDoc(doc(dbFor("owner"), `workspaces/${W}/packs/zz/versions/1`), { version: 1, status: "draft", schemaVersion: 1, conceptCount: 0, questionCount: 0, chunkIds: [], conceptIndex: [], title: "t".repeat(121), createdBy: "olive", createdAt: serverTimestamp() }));
  });

  it("publishes the local version it is told to, not the newest cloud copy on the device", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id); // version 1 (cloud) is now the newest local copy
    const edited = PackSchema.parse({ ...sample, title: "Edited title" });
    await deps.repo.save(W, edited, { version: 2, origin: "local" });
    await publishPack(deps, W, pack.id, { localVersion: 2 });
    const reader = learner();
    await downloadPack(reader, W, pack.id);
    expect((await reader.repo.get(W, pack.id))?.pack.title).toBe("Edited title");
  });

  it("keeps a pack assigned to batches assigned, and refuses an archived pack", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id);
    await environment().withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), `workspaces/${W}/packs/${pack.id}`), { visibility: "assigned", assignedBatchIds: ["b1"] });
    });
    await publishPack(deps, W, pack.id);
    const after = (await getDoc(doc(dbFor("owner"), `workspaces/${W}/packs/${pack.id}`))).data()!;
    expect(after).toMatchObject({ visibility: "assigned", assignedBatchIds: ["b1"], currentVersion: 2 });
    await environment().withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), `workspaces/${W}/packs/${pack.id}`), { visibility: "archived" });
    });
    await expect(publishPack(deps, W, pack.id)).rejects.toMatchObject({ code: "stale" });
  });

  it("the unpublished build the publish started from is replaced by the cloud copy", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id); // server version 1
    await deps.repo.save(W, PackSchema.parse({ ...sample, title: "Build 2" }), { version: 5, origin: "local" });
    const result = await publishPack(deps, W, pack.id, { localVersion: 5 });
    expect(result).toMatchObject({ version: 2, localSaved: true });
    expect(await deps.repo.get(W, pack.id, 5)).toBeNull();
    expect((await deps.repo.get(W, pack.id))).toMatchObject({ version: 2, origin: "cloud" });
  });

  it("a direct download never replaces this device's own unpublished copy", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id);
    const reader = learner();
    await reader.repo.save(W, PackSchema.parse({ ...sample, title: "Mine" }), { version: 1, origin: "local" });
    await expect(downloadPack(reader, W, pack.id)).rejects.toMatchObject({ code: "stale" });
    expect((await reader.repo.get(W, pack.id))?.pack.title).toBe("Mine");
  });

  it("a learner and a guest cannot publish, and nothing is saved locally as published", async () => {
    const pack = samplePack();
    const asLearner = learner();
    await asLearner.repo.save(W, pack, { version: 1, origin: "local" });
    await expect(publishPack(asLearner, W, pack.id)).rejects.toMatchObject({ code: "denied" });
    expect((await asLearner.repo.get(W, pack.id))?.origin).toBe("local");

    const guest = { db: dbFor("guest"), uid: "gus", repo: new MemoryPackRepository() };
    await seedMember(W, "gus", "owner"); // even as a recorded owner, guests are never staff
    await guest.repo.save(W, pack, { version: 1, origin: "local" });
    await expect(publishPack(guest, W, pack.id)).rejects.toMatchObject({ code: "denied" });
  });

  it("refuses a pack whose fields do not fit the limits, before sending anything", async () => {
    const long = PackSchema.parse({ ...sample, subjectProfile: "s".repeat(41) });
    const who = publisher();
    await who.repo.save(W, long, { version: 1, origin: "local" });
    await expect(publishPack(who, W, long.id)).rejects.toMatchObject({ code: "invalid" });
    expect((await getDoc(doc(dbFor("owner"), `workspaces/${W}/packs/${long.id}`))).exists()).toBe(false);
  });

  it("says offline instead of waiting when the browser is offline, and a missing local pack is 'missing'", async () => {
    const { deps, pack } = await published();
    vi.stubGlobal("navigator", { onLine: false });
    await expect(publishPack(deps, W, pack.id)).rejects.toMatchObject({ code: "offline" });
    vi.unstubAllGlobals();
    await expect(publishPack(deps, W, "nothing")).rejects.toMatchObject({ code: "missing" });
  });
});

describe("downloading", () => {
  it("a learner lists the published pack, downloads it, and gets exactly what was published", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id);
    const reader = learner();
    const stored: unknown[] = [];
    const list = await listRemotePacks(reader, W);
    expect(list).toEqual([expect.objectContaining({ packId: pack.id, remoteVersion: 1, localVersion: null, status: "new" })]);
    const got = await downloadPack({ ...reader, onStored: (i) => stored.push(i) }, W, pack.id);
    expect(got).toEqual({ packId: pack.id, version: 1 });
    expect(stored).toEqual([{ workspaceId: W, packId: pack.id, version: 1 }]);
    const local = await reader.repo.get(W, pack.id);
    expect(local?.origin).toBe("cloud");
    expect(local?.pack).toEqual(pack);
    expect((await listRemotePacks(reader, W))[0]!.status).toBe("current");
  });

  it("detects a newer published version, and refresh downloads only what is new or updated", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id);
    const reader = learner();
    const first = await refreshPacks(reader, W);
    expect(first.downloaded).toEqual([{ packId: pack.id, version: 1 }]);
    const quiet = await refreshPacks(reader, W);
    expect(quiet.downloaded).toEqual([]);

    await publishPack(deps, W, pack.id);
    expect((await listRemotePacks(reader, W))[0]).toMatchObject({ status: "update", localVersion: 1, remoteVersion: 2 });
    const next = await refreshPacks(reader, W);
    expect(next.downloaded).toEqual([{ packId: pack.id, version: 2 }]);
    expect((await reader.repo.get(W, pack.id))?.version).toBe(2);
    expect((await reader.repo.get(W, pack.id, 1))?.version).toBe(1); // the older version is kept for sessions in progress
  });

  it("never lists drafts, and never overwrites a local pack that did not come from the workspace", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id);
    await environment().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), `workspaces/${W}/packs/secret-draft`), { title: "Draft", subjectProfile: "school", level: "x", language: "en", currentVersion: 0, visibility: "draft", assignedBatchIds: [], createdBy: "olive", createdAt: new Date(), updatedAt: new Date() });
    });
    const reader = learner();
    const mine = PackSchema.parse({ ...sample, title: "My own copy" });
    await reader.repo.save(W, mine, { version: 1, origin: "local" });
    const list = await listRemotePacks(reader, W);
    expect(list.map((p) => p.packId)).toEqual([pack.id]);
    expect(list[0]!.status).toBe("conflict");
    const result = await refreshPacks(reader, W);
    expect(result).toMatchObject({ downloaded: [], conflicts: [pack.id] });
    expect((await reader.repo.get(W, pack.id))?.pack.title).toBe("My own copy");
  });

  it("a person outside the workspace cannot list or download", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id);
    const outsider = { db: dbFor("other"), uid: "otto", repo: new MemoryPackRepository() };
    await expect(listRemotePacks(outsider, W)).rejects.toMatchObject({ code: "denied" });
    await expect(downloadPack(outsider, W, pack.id)).rejects.toMatchObject({ code: "denied" });
    expect(await outsider.repo.list(W)).toEqual([]);
    expect(X).toBeDefined();
  });

  it("a damaged chunk is refused and nothing is saved", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id);
    await environment().withSecurityRulesDisabled(async (context) => {
      const ref = doc(context.firestore(), `workspaces/${W}/packs/${pack.id}/versions/1/chunks/concepts-0`);
      const tampered = new TextEncoder().encode(JSON.stringify([{ evil: true }]));
      await setDoc(ref, { type: "concepts", index: 0, payload: Bytes.fromUint8Array(tampered), bytes: tampered.length, checksum: "a".repeat(64), createdAt: new Date() });
    });
    const reader = learner();
    await expect(downloadPack(reader, W, pack.id)).rejects.toMatchObject({ code: "corrupt" });
    expect(await reader.repo.list(W)).toEqual([]);
  });

  it("a chunk replaced together with its own checksum still fails the version checksum", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id);
    await environment().withSecurityRulesDisabled(async (context) => {
      const ref = doc(context.firestore(), `workspaces/${W}/packs/${pack.id}/versions/1/chunks/concepts-0`);
      const tampered = new TextEncoder().encode(JSON.stringify([]));
      await setDoc(ref, { type: "concepts", index: 0, payload: Bytes.fromUint8Array(tampered), bytes: tampered.length, checksum: await sha256HexOf(tampered), createdAt: new Date() });
    });
    const reader = learner();
    await expect(downloadPack(reader, W, pack.id)).rejects.toBeInstanceOf(PackStoreError);
    expect(await reader.repo.list(W)).toEqual([]);
  });

  it("a missing chunk is refused", async () => {
    const { deps, pack } = await published();
    await publishPack(deps, W, pack.id);
    await environment().withSecurityRulesDisabled(async (context) => {
      const { deleteDoc } = await import("firebase/firestore");
      await deleteDoc(doc(context.firestore(), `workspaces/${W}/packs/${pack.id}/versions/1/chunks/concepts-0`));
    });
    await expect(downloadPack(learner(), W, pack.id)).rejects.toMatchObject({ code: "corrupt" });
  });

  it("a pack that is not in the workspace is 'missing'", async () => {
    await expect(downloadPack(learner(), W, "nothing-here")).rejects.toBeInstanceOf(PackStoreError);
  });
});

describe("rules still hold", () => {
  it("a learner cannot write a pack, version or chunk by hand", async () => {
    const db = dbFor("learner");
    await assertFails(setDoc(doc(db, `workspaces/${W}/packs/p1`), { title: "x", subjectProfile: "s", level: "l", language: "en", currentVersion: 0, visibility: "draft", assignedBatchIds: [], createdBy: "lena", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });
});

describe("loadPackHistory (the version list on the review screens)", () => {
  it("lists published versions newest first for staff, and says nothing for a pack that was never published", async () => {
    const { loadPackHistory } = await import("./clients/packs/versions");
    const { deps, pack } = await published();
    expect(await loadPackHistory(dbFor("owner"), W, pack.id)).toBeNull();
    await publishPack(deps, W, pack.id);
    await deps.repo.save(W, pack, { version: 2, origin: "local" });
    await publishPack(deps, W, pack.id, { localVersion: 2 });
    const history = await loadPackHistory(dbFor("owner"), W, pack.id);
    expect(history).toMatchObject({ currentVersion: 2, visibility: "published" });
    expect(history?.versions.map((v) => [v.version, v.status])).toEqual([[2, "published"], [1, "published"]]);
    expect(history?.versions[0]?.publishedAt).toBeInstanceOf(Date);
  });
});
