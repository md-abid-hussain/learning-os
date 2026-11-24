import type { Source } from "@learning-os/schema";
import { db } from "@/data/db";
import { getJobs } from "@/jobs/runtime";
import { removeSearchEntry } from "@/components/SearchSuggestions";
import { bm25Retriever } from "./retriever";
import { ReadError, preparePhoto, readImage, readPdf, type Where } from "./read";

const MAX_TEXT = 2_000_000;

export function newSourceId(): string {
  return `src-${crypto.randomUUID().slice(0, 12)}`;
}

/** A web address with a scheme, or null when the text is not one. */
export function normaliseUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const withScheme = /^https?:\/\//i.test(text) ? text : /^www\./i.test(text) || /^[\w-]+(\.[\w-]+)+(\/|$)/.test(text) ? `https://${text}` : null;
  if (!withScheme) return null;
  try {
    const url = new URL(withScheme);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

async function create(source: Omit<Source, "createdAt" | "keyTerms" | "passageCount" | "status">, text?: string): Promise<Source> {
  const row: Source = { ...source, keyTerms: [], passageCount: 0, status: "pending", createdAt: Date.now() };
  await db.transaction("rw", db.sources, db.sourceTexts, async () => {
    await db.sources.put(row);
    if (text !== undefined) await db.sourceTexts.put({ sourceId: row.id, text: text.slice(0, MAX_TEXT) });
  });
  return row;
}

/** Some text the learner typed or pasted: chunked, indexed and summarised on this device. Nothing leaves it. */
export async function addNote(title: string, text: string, courseId?: string): Promise<Source> {
  const source = await create({ id: newSourceId(), kind: "note", title: title.trim().slice(0, 200) || "Note", courseId }, text);
  await getJobs().enqueue({ kind: "source.ingest", where: "device", params: { sourceId: source.id, title: `Reading “${source.title}”` } });
  return source;
}

/** A text file (.txt or .md) the learner chose. The file is read in the browser and never uploaded. */
export async function addFile(file: File, courseId?: string): Promise<Source> {
  const text = await file.text();
  const source = await create({ id: newSourceId(), kind: "file", title: file.name.replace(/\.[^.]+$/, "").slice(0, 200) || file.name, courseId }, text);
  await getJobs().enqueue({ kind: "source.ingest", where: "device", params: { sourceId: source.id, title: `Reading “${source.title}”` } });
  return source;
}

export interface ImportResult {
  source: Source;
  /** A sentence for the learner on how it was read, and what was left out. */
  note: string;
}

const baseName = (name: string) => name.replace(/\.[^.]+$/, "").slice(0, 200) || name;

function whereNote(tally: Where): string {
  if (tally.device + tally.cloud === 0) return "Read in your browser.";
  if (tally.cloud === 0) return "Read by the on-device model.";
  return tally.device === 0 ? "Read by the cloud." : "Read by the on-device model and the cloud.";
}

async function finish(title: string, text: string, courseId: string | undefined): Promise<Source> {
  if (!text.trim()) throw new ReadError("No readable text was found.");
  const source = await create({ id: newSourceId(), kind: "file", title, courseId }, text);
  await getJobs().enqueue({ kind: "source.ingest", where: "device", params: { sourceId: source.id, title: `Reading “${source.title}”` } });
  return source;
}

/** A PDF the learner chose. Text PDFs are read in the browser; a scan is read page by page by a model (device first). */
export async function addPdf(file: File, onProgress: (label: string) => void, courseId?: string, signal?: AbortSignal): Promise<ImportResult> {
  const tally: Where = { device: 0, cloud: 0 };
  const read = await readPdf(file, onProgress, tally, signal);
  const source = await finish(baseName(file.name), read.text, courseId);
  const cut = read.truncatedFrom ? ` Only the first ${read.pages} of ${read.truncatedFrom} pages were read.` : "";
  return { source, note: `${read.pages} pages. ${whereNote(tally)}${cut}` };
}

/** A photo of a page or of notes. A model reads it (on the device when its model is ready), then it is indexed like any text. */
export async function addPhoto(file: File, onProgress: (label: string) => void, courseId?: string, signal?: AbortSignal): Promise<ImportResult> {
  const tally: Where = { device: 0, cloud: 0 };
  onProgress("preparing the photo");
  const photo = await preparePhoto(file);
  onProgress("reading the photo");
  const text = await readImage(photo, tally, signal);
  if (!text) throw new ReadError("No readable text was found in that photo. Try a sharper one, with the page filling the frame.");
  const source = await finish(baseName(file.name), text, courseId);
  return { source, note: whereNote(tally) };
}

/** A web page: the cloud reads it with URL context (the only place that can browse), then it is chunked and indexed here. */
export async function addUrl(raw: string, courseId?: string): Promise<Source> {
  const url = normaliseUrl(raw);
  if (!url) throw new Error("That does not look like a web address.");
  const source = await create({ id: newSourceId(), kind: "url", title: new URL(url).hostname, url, courseId });
  await getJobs().enqueue({ kind: "web.fetch", where: "cloud", params: { sourceId: source.id, url, title: `Reading ${new URL(url).hostname}` } });
  return source;
}

/** A web search on a topic: the cloud answers with Google Search grounding; the answer and its sources become a source. */
export async function addSearch(query: string, courseId?: string): Promise<Source> {
  const q = query.trim().slice(0, 300);
  if (!q) throw new Error("Write what to search for.");
  const source = await create({ id: newSourceId(), kind: "search", title: q.slice(0, 200), courseId });
  await getJobs().enqueue({ kind: "web.search", where: "cloud", params: { sourceId: source.id, query: q, title: `Searching the web: ${q.slice(0, 60)}` } });
  return source;
}

/** Remove a source, its passages and its place in the index. */
export async function deleteSource(id: string): Promise<void> {
  const ids = (await db.passages.where("sourceId").equals(id).primaryKeys()) as string[];
  await db.transaction("rw", db.sources, db.passages, db.sourceTexts, async () => {
    await db.passages.where("sourceId").equals(id).delete();
    await db.sourceTexts.delete(id);
    await db.sources.delete(id);
  });
  await removeSearchEntry(id);
  await bm25Retriever.remove(ids);
}
