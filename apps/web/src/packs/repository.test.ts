import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import sample from "./samples/sample-math-8.json";
import { openPackRepository } from "./dexieRepository";
import { MemoryPackRepository } from "./memoryRepository";
import { InvalidPackError, type PackRepository } from "./repository";
import { ensureSamplePack, SAMPLE_PACK_ID } from "./seed";

const clone = <T,>(value: T): T => structuredClone(value);
const WS = "p_alice";

const implementations: [string, () => PackRepository][] = [
  ["memory", () => new MemoryPackRepository()],
  ["IndexedDB", () => openPackRepository(`packs-${crypto.randomUUID()}`, { indexedDB: new IDBFactory(), IDBKeyRange })],
];

describe.each(implementations)("PackRepository (%s)", (_name, make) => {
  it("saves a valid pack and reads it back by id, newest version first", async () => {
    const repo = make();
    await repo.save(WS, sample, { version: 1, origin: "sample", savedAt: 10 });
    const v2 = clone(sample);
    v2.title = "Linear equations, second edition";
    await repo.save(WS, v2, { version: 2, origin: "cloud", savedAt: 20 });

    expect((await repo.get(WS, SAMPLE_PACK_ID))?.version).toBe(2);
    expect((await repo.get(WS, SAMPLE_PACK_ID, 1))?.pack.title).toBe("Linear equations");
    expect((await repo.get(WS, SAMPLE_PACK_ID, 2))?.pack.title).toBe("Linear equations, second edition");
    expect(await repo.get(WS, SAMPLE_PACK_ID, 3)).toBeNull();
    expect(await repo.get(WS, "no-such-pack")).toBeNull();
  });

  it("lists the newest version of each pack in a workspace, without other workspaces", async () => {
    const repo = make();
    await repo.save(WS, sample, { version: 1 });
    await repo.save(WS, { ...clone(sample), title: "Linear equations v2" }, { version: 2 });
    await repo.save(WS, { ...clone(sample), id: "another-pack", title: "Another pack" }, { version: 1 });
    await repo.save("p_bob", sample, { version: 1 });

    const list = await repo.list(WS);
    expect(list.map((p) => [p.packId, p.version, p.title])).toEqual([
      ["another-pack", 1, "Another pack"],
      [SAMPLE_PACK_ID, 2, "Linear equations v2"],
    ]);
    expect(list[1]).toMatchObject({ conceptCount: 5, level: "Class 8", language: "en" });
    expect(await repo.list("nobody")).toEqual([]);
  });

  it("refuses a pack that is not valid, and saves nothing", async () => {
    const repo = make();
    const broken = clone(sample);
    broken.questions[0]!.conceptIds = ["not-a-concept"];
    await expect(repo.save(WS, broken)).rejects.toBeInstanceOf(InvalidPackError);
    await expect(repo.save(WS, { id: "x" })).rejects.toThrow(/Not a valid pack/);
    await expect(repo.save(WS, null)).rejects.toBeInstanceOf(InvalidPackError);
    await expect(repo.save(WS, "not a pack")).rejects.toBeInstanceOf(InvalidPackError);

    const mcq = clone(sample);
    mcq.questions[0]!.answer = "an option that is not offered";
    await expect(repo.save(WS, mcq)).rejects.toBeInstanceOf(InvalidPackError);

    const written = clone(sample);
    written.questions.find((q) => q.type === "short")!.rubric = undefined as never;
    await expect(repo.save(WS, written)).rejects.toBeInstanceOf(InvalidPackError);

    expect(await repo.list(WS)).toEqual([]);
    expect(await repo.get(WS, SAMPLE_PACK_ID)).toBeNull();
  });

  it("says which part of a refused pack is wrong, in plain words", async () => {
    const repo = make();
    const mcq = clone(sample);
    mcq.questions[0]!.answer = "an option that is not offered";
    const error = await repo.save(WS, mcq).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InvalidPackError);
    expect((error as InvalidPackError).issues.join("\n")).toMatch(/questions\.0\.answer.*one of the options/);
  });

  it("refuses a version that is not a whole number of at least 1", async () => {
    const repo = make();
    await expect(repo.save(WS, sample, { version: 0 })).rejects.toBeInstanceOf(InvalidPackError);
    await expect(repo.save(WS, sample, { version: 1.5 })).rejects.toBeInstanceOf(InvalidPackError);
    expect(await repo.list(WS)).toEqual([]);
  });

  it("saving the same version again replaces it", async () => {
    const repo = make();
    await repo.save(WS, sample, { version: 1, savedAt: 1 });
    await repo.save(WS, { ...clone(sample), title: "Renamed" }, { version: 1, savedAt: 2 });
    expect((await repo.list(WS)).map((p) => p.title)).toEqual(["Renamed"]);
    expect((await repo.get(WS, SAMPLE_PACK_ID))?.savedAt).toBe(2);
  });

  it("deletes one version or all versions of a pack", async () => {
    const repo = make();
    await repo.save(WS, sample, { version: 1 });
    await repo.save(WS, sample, { version: 2 });
    await repo.delete(WS, SAMPLE_PACK_ID, 2);
    expect((await repo.get(WS, SAMPLE_PACK_ID))?.version).toBe(1);
    await repo.save(WS, sample, { version: 2 });
    await repo.delete(WS, SAMPLE_PACK_ID);
    expect(await repo.get(WS, SAMPLE_PACK_ID)).toBeNull();
    expect(await repo.list(WS)).toEqual([]);
    await expect(repo.delete(WS, "never-saved")).resolves.toBeUndefined();
  });

  it("keeps a workspace's packs apart", async () => {
    const repo = make();
    await repo.save(WS, sample);
    expect(await repo.get("p_bob", SAMPLE_PACK_ID)).toBeNull();
    await repo.delete("p_bob", SAMPLE_PACK_ID);
    expect(await repo.get(WS, SAMPLE_PACK_ID)).not.toBeNull();
  });

  it("adds the sample once per workspace, and not again after it is deleted", async () => {
    const repo = make();
    await ensureSamplePack(repo, WS);
    const stored = await repo.get(WS, SAMPLE_PACK_ID);
    expect(stored).toMatchObject({ origin: "sample", version: 1 });
    expect(stored?.pack.concepts).toHaveLength(5);

    await repo.delete(WS, SAMPLE_PACK_ID);
    await ensureSamplePack(repo, WS);
    expect(await repo.get(WS, SAMPLE_PACK_ID)).toBeNull();

    await ensureSamplePack(repo, "p_bob");
    expect(await repo.get("p_bob", SAMPLE_PACK_ID)).not.toBeNull();
  });
});

describe("PackRepository (IndexedDB) on damaged data", () => {
  it("skips a stored pack that no longer matches the schema and falls back to the version before it", async () => {
    const repo = openPackRepository(`packs-${crypto.randomUUID()}`, { indexedDB: new IDBFactory(), IDBKeyRange });
    await repo.save(WS, sample, { version: 1 });
    await repo.save(WS, sample, { version: 2 });
    // Damage version 2 the way an old app build or a browser fault could.
    const db = (repo as unknown as { db: { packs: { update(key: unknown, change: object): Promise<number> } } }).db;
    await db.packs.update([WS, SAMPLE_PACK_ID, 2], { pack: { id: SAMPLE_PACK_ID, nonsense: true } });

    expect((await repo.get(WS, SAMPLE_PACK_ID))?.version).toBe(1);
    expect(await repo.get(WS, SAMPLE_PACK_ID, 2)).toBeNull();
  });
});
