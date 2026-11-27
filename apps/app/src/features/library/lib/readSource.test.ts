import type { JobContext } from "@learning-os/jobs";
import type { Job } from "@learning-os/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, getKv } from "@/data/db";

const read = vi.hoisted(() => ({ preparePhoto: vi.fn(), readImage: vi.fn(), readPdf: vi.fn() }));
vi.mock("@/kernel/runtime", () => ({ runTask: vi.fn(), trackedKernel: () => null, getRuntimeState: () => ({ device: "unsupported" }) }));
vi.mock("./read", async () => ({ ...(await vi.importActual<typeof import("./read")>("./read")), ...read }));
const waits = vi.hoisted(() => ({ publishJobWait: vi.fn() }));
vi.mock("@/jobs/waits", () => waits);

import { readSource } from "./handlers";
import { addPhoto, addPdf, deleteSource, importFileKey } from "./sources";
import { ReadError } from "./read";

function ctx(params: Record<string, unknown>, attempts = 1) {
  const children: unknown[] = [];
  const reports: string[] = [];
  const c: JobContext = {
    job: { id: "j1", kind: "source.read", params, state: "running", progress: { done: 0, total: 0, label: "" }, where: "auto", attempts, createdAt: 1, updatedAt: 1 } as Job,
    signal: new AbortController().signal,
    report: (p) => void reports.push(p.label ?? ""),
    checkpoint: async () => {},
    enqueueChild: async (child) => {
      children.push(child);
      return {} as Job;
    },
  };
  return { c, children, reports };
}

const enqueued: unknown[] = [];
vi.mock("@/jobs/runtime", () => ({ getJobs: () => ({ enqueue: async (j: unknown) => void enqueued.push(j) }) }));

beforeEach(async () => {
  enqueued.length = 0;
  Object.values(read).forEach((f) => f.mockReset());
  waits.publishJobWait.mockReset();
  await Promise.all([db.sources.clear(), db.sourceTexts.clear(), db.kv.clear()]);
});

const photoFile = () => new File([new Uint8Array([1, 2, 3])], "notes.jpg", { type: "image/jpeg" });

describe("adding a photo or a PDF", () => {
  it("keeps the file on the device and queues a source.read job instead of reading in the sheet", async () => {
    const source = await addPhoto(photoFile());
    expect(enqueued).toEqual([{ kind: "source.read", where: "auto", params: { sourceId: source.id, how: "photo", title: "Reading “notes”" } }]);
    expect((await getKv<{ name: string } | null>(importFileKey(source.id), null))?.name).toBe("notes.jpg");
    expect((await db.sources.get(source.id))?.status).toBe("pending");
    const pdf = await addPdf(new File([new Uint8Array([1])], "book.pdf", { type: "application/pdf" }));
    expect(enqueued[1]).toMatchObject({ params: { how: "pdf", sourceId: pdf.id } });
  });
  it("removes the waiting file when the source is deleted", async () => {
    const source = await addPhoto(photoFile());
    await deleteSource(source.id);
    expect(await getKv(importFileKey(source.id), null)).toBeNull();
  });
});

describe("the source.read job", () => {
  it("reads the photo, stores its text, removes the file, ends any wait and hands on to source.ingest", async () => {
    const source = await addPhoto(photoFile());
    read.preparePhoto.mockResolvedValue({ mimeType: "image/jpeg", base64: "AAAA" });
    read.readImage.mockImplementation(async (_p, tally, _s, onWait) => {
      onWait?.({ reason: "retry", delayMs: 5000 });
      tally.device += 1;
      return "Some page text that is long enough.";
    });
    const { c, children, reports } = ctx({ sourceId: source.id, how: "photo" });
    const note = await readSource(c);
    expect(note).toBe("Read by the on-device model.");
    expect((await db.sourceTexts.get(source.id))?.text).toContain("page text");
    expect(await getKv(importFileKey(source.id), null)).toBeNull();
    expect(children).toEqual([expect.objectContaining({ kind: "source.ingest", params: expect.objectContaining({ sourceId: source.id }) })]);
    expect(reports).toContain("reading the photo");
    expect(waits.publishJobWait).toHaveBeenCalledWith("j1", { reason: "retry", delayMs: 5000 });
    expect(waits.publishJobWait).toHaveBeenLastCalledWith("j1", undefined);
  });
  it("fails the source in plain words, keeps the file for a retry, and ends the wait", async () => {
    const source = await addPhoto(photoFile());
    read.preparePhoto.mockResolvedValue({ mimeType: "image/jpeg", base64: "AAAA" });
    read.readImage.mockRejectedValue(new ReadError("Reading an image needs the on-device model or the cloud, and neither can take it right now."));
    // While the job will try again the source is not called failed; on the last attempt it is.
    await expect(readSource(ctx({ sourceId: source.id, how: "photo" }).c)).rejects.toThrow(/neither can take it/);
    expect((await db.sources.get(source.id))?.status).toBe("pending");
    await expect(readSource(ctx({ sourceId: source.id, how: "photo" }, 3).c)).rejects.toThrow(/neither can take it/);
    expect((await db.sources.get(source.id))?.status).toBe("failed");
    expect(await getKv(importFileKey(source.id), null)).not.toBeNull();
    expect(waits.publishJobWait).toHaveBeenLastCalledWith("j1", undefined);
    // The retry starts again from the kept file.
    read.readImage.mockResolvedValue("Now it works and this is long enough.");
    await readSource(ctx({ sourceId: source.id, how: "photo" }).c);
    expect((await db.sourceTexts.get(source.id))?.text).toContain("Now it works");
  });
  it("reads a PDF with the progress in the tray, and says when the file is gone", async () => {
    const pdf = await addPdf(new File([new Uint8Array([1])], "book.pdf", { type: "application/pdf" }));
    read.readPdf.mockImplementation(async (_f, onProgress) => {
      onProgress("reading page 1 of 2");
      return { text: "[Page 1]\nHello world text", pages: 2, how: "text" };
    });
    const { c, reports } = ctx({ sourceId: pdf.id, how: "pdf" });
    expect(await readSource(c)).toBe("2 pages. Read in your browser.");
    expect(reports).toContain("reading page 1 of 2");
    // Nothing left to read, and a source with no text: a clear failure, not a silent success.
    await db.sourceTexts.delete(pdf.id);
    await db.sources.update(pdf.id, { status: "pending" });
    await expect(readSource(ctx({ sourceId: pdf.id, how: "pdf" }).c)).rejects.toThrow(/no longer on this device/);
  });
});
