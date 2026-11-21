import { describe, expect, it } from "vitest";
import { MemoryEventStore } from "@learning-os/learner-model";
import { stateDocId, type StudyEvent } from "@learning-os/schema";
import sample from "../packs/samples/sample-math-8.json";
import { MemoryPackRepository } from "../packs/memoryRepository";
import { SAMPLE_PACK_ID } from "../packs/seed";
import { discardGuestWork, readGuestWork, writeGuestWork } from "./guestWork";

const built = { ...structuredClone(sample), id: "my-pack", title: "Built by the guest" };
const event = (id: string, packId: string): StudyEvent => ({ v: 1, id, ts: 1, deviceId: "d", packId, conceptId: "c1", type: "answered", questionId: "q1", outcome: "correct" }) as StudyEvent;

describe("guest work", () => {
  it("copies built packs and their study events into the account's Personal workspace, once", async () => {
    const repo = new MemoryPackRepository();
    const guestEvents = new MemoryEventStore();
    await repo.save("p_guest", sample, { origin: "sample" });
    await repo.save("p_guest", built, { origin: "local", version: 2 });
    await guestEvents.append([event("a", stateDocId("p_guest", "my-pack")), event("b", stateDocId("p_guest", SAMPLE_PACK_ID))]);

    const work = await readGuestWork("guest", repo, guestEvents);
    expect(work.packs.map((p) => p.packId)).toEqual(["my-pack"]);
    expect(work.events.map((e) => e.id).sort()).toEqual(["a", "b"]);

    const accountEvents = new MemoryEventStore();
    await writeGuestWork(work, "acct", repo, accountEvents);
    await writeGuestWork(work, "acct", repo, accountEvents); // a retry changes nothing
    expect((await repo.get("p_acct", "my-pack"))?.version).toBe(2);
    expect((await repo.list("p_acct")).map((p) => p.packId)).toEqual(["my-pack"]);
    expect((await accountEvents.readUnsent()).map((e) => e.id).sort()).toEqual(["a", "b"]);
    // Re-keyed to the account's own Personal workspace, so the account's screens see them.
    expect((await accountEvents.readAll(stateDocId("p_acct", "my-pack"))).map((e) => e.id)).toEqual(["a"]);
    expect((await accountEvents.readAll(stateDocId("p_guest", "my-pack")))).toEqual([]);
  });

  it("does not overwrite a pack the account already has", async () => {
    const repo = new MemoryPackRepository();
    await repo.save("p_acct", { ...built, title: "Already there" }, { origin: "local", version: 1 });
    await writeGuestWork({ packs: [{ workspaceId: "p_guest", packId: "my-pack", version: 1, pack: built as never, origin: "local", savedAt: 1 }], events: [] }, "acct", repo, new MemoryEventStore());
    expect((await repo.get("p_acct", "my-pack"))?.pack.title).toBe("Already there");
  });

  it("discards the guest's packs and learner database", async () => {
    const repo = new MemoryPackRepository();
    await repo.save("p_guest", built, { origin: "local" });
    const deleted: string[] = [];
    await discardGuestWork("guest", repo, async (uid) => void deleted.push(uid));
    expect(await repo.list("p_guest")).toEqual([]);
    expect(deleted).toEqual(["guest"]);
  });
});
