import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";

const enqueue = vi.fn();
vi.mock("@/jobs/runtime", () => ({ getJobs: () => ({ enqueue }) }));

import { BridgeError, inboxGet, inboxList, EXTENSION_ID } from "./bridge";
import { importCapture, pullCapture, sourceIdFor } from "./importCapture";

type Reply = unknown;
function extension(handler: (message: { type: string; id?: string }) => Reply | "fail") {
  const sent: unknown[] = [];
  const runtime: { lastError?: { message: string }; sendMessage: (id: string, m: unknown, cb: (r: unknown) => void) => void } = {
    sendMessage(id, m, cb) {
      sent.push({ id, m });
      const reply = handler(m as { type: string });
      runtime.lastError = reply === "fail" ? { message: "no receiver" } : undefined;
      cb(reply === "fail" ? undefined : reply);
    },
  };
  vi.stubGlobal("chrome", { runtime });
  return sent;
}

const page = { id: "11111111-2222-3333-4444-555555555555", url: "https://example.org/photosynthesis", title: "Photosynthesis", text: "Plants make sugar from light.", capturedAt: 5 };

beforeEach(async () => {
  enqueue.mockReset();
  vi.unstubAllGlobals();
  await Promise.all([db.sources.clear(), db.sourceTexts.clear()]);
});

describe("pulling a capture from the extension", () => {
  it("is refused cleanly where there is no extension", async () => {
    vi.stubGlobal("chrome", undefined);
    await expect(inboxList()).rejects.toMatchObject({ reason: "no-extension" });
  });

  it("addresses the extension by its pinned id and reports a closed door as unreachable", async () => {
    const sent = extension(() => "fail");
    await expect(inboxGet("x")).rejects.toBeInstanceOf(BridgeError);
    expect(sent[0]).toMatchObject({ id: EXTENSION_ID });
  });

  it("does not trust a reply that is not the shape it asked for", async () => {
    extension(() => ({ ok: true, capture: { id: "a", url: 3 } }));
    await expect(inboxGet("a")).rejects.toMatchObject({ reason: "bad-reply" });
    extension(() => ({ ok: false, error: "not-found" }));
    await expect(inboxGet("a")).rejects.toMatchObject({ reason: "not-found" });
  });

  it("stores the page as a capture source, starts reading it, and acknowledges", async () => {
    const sent = extension((m) => (m.type === "inbox.get" ? { ok: true, capture: page } : { ok: true }));
    const { source, existed } = await pullCapture(page.id);
    expect(existed).toBe(false);
    expect(source).toMatchObject({ id: sourceIdFor(page.id), kind: "capture", title: "Photosynthesis", url: page.url, status: "pending" });
    expect((await db.sourceTexts.get(source.id))?.text).toBe(page.text);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: "source.ingest", where: "device", params: expect.objectContaining({ sourceId: source.id }) }));
    expect(sent.map((s) => (s as { m: { type: string } }).m.type)).toEqual(["inbox.get", "inbox.ack"]);
  });

  it("never adds the same capture twice", async () => {
    await importCapture(page);
    const again = await importCapture(page);
    expect(again.existed).toBe(true);
    expect(await db.sources.count()).toBe(1);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it("refuses a page whose address is not http or https", async () => {
    await expect(importCapture({ ...page, url: "javascript:alert(1)" })).rejects.toThrow();
  });
});
