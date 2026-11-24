import type { Source } from "@learning-os/schema";
import { db } from "@/data/db";
import { getJobs } from "@/jobs/runtime";
import { inboxAck, inboxGet, type CapturedPage } from "./bridge";

const MAX_TEXT = 2_000_000;

/** The same capture always gets the same source id, so pulling it twice (a refresh, a second tab) never doubles it. */
export const sourceIdFor = (captureId: string): string => `src-cap-${captureId.replace(/[^A-Za-z0-9]/g, "").slice(0, 12)}`;

/**
 * Makes a captured page a Source of kind `capture`: the text is stored on this device, then the usual `source.ingest` job
 * cuts it into passages and indexes it. The page text came from the learner's own browser and goes nowhere else.
 */
export async function importCapture(page: CapturedPage): Promise<{ source: Source; existed: boolean }> {
  // The address comes from another program: only a web address may become a source link (never javascript: or data:).
  if (!/^https?:\/\//i.test(page.url)) throw new Error("A captured page needs a web address.");
  const id = sourceIdFor(page.id);
  const existing = await db.sources.get(id);
  if (existing) return { source: existing, existed: true };
  const source: Source = {
    id,
    kind: "capture",
    title: page.title.trim().slice(0, 200) || new URL(page.url).hostname,
    url: page.url,
    keyTerms: [],
    passageCount: 0,
    status: "pending",
    createdAt: Date.now(),
  };
  await db.transaction("rw", db.sources, db.sourceTexts, async () => {
    await db.sources.put(source);
    await db.sourceTexts.put({ sourceId: id, text: page.text.slice(0, MAX_TEXT) });
  });
  await getJobs().enqueue({ kind: "source.ingest", where: "device", params: { sourceId: id, title: `Reading “${source.title}”` } });
  return { source, existed: false };
}

/** Pull one capture from the extension, keep it, and tell the extension it arrived. */
export async function pullCapture(captureId: string): Promise<{ source: Source; existed: boolean }> {
  const result = await importCapture(await inboxGet(captureId));
  await inboxAck(captureId);
  return result;
}
