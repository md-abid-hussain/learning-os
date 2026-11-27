import type { Source } from "@learning-os/schema";
import { db } from "@/data/db";
import { getJobs } from "@/jobs/runtime";
import { removeSearchEntry } from "@/components/SearchSuggestions";
import { bm25Retriever } from "./retriever";
import { setKv } from "@/data/db";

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

/** Where an imported file waits while its job reads it: in this browser's database, never sent anywhere. */
export const importFileKey = (sourceId: string) => `import.file.${sourceId}`;
export interface StoredImport {
  name: string;
  type: string;
  bytes: ArrayBuffer;
}

const baseName = (name: string) => name.replace(/\.[^.]+$/, "").slice(0, 200) || name;

/**
 * A PDF or a photo: the file is kept on this device and a `source.read` job in the Jobs tray reads it (text PDFs in the browser;
 * a scan or a photo by a model, on the device first), then the usual indexing follows. Closing the sheet loses nothing: the job
 * carries on, shows its progress and its waits in the tray, and can be retried from there.
 */
async function addImport(file: File, how: "pdf" | "photo", courseId: string | undefined): Promise<Source> {
  const source = await create({ id: newSourceId(), kind: "file", title: baseName(file.name), courseId });
  await setKv(importFileKey(source.id), { name: file.name, type: file.type, bytes: await file.arrayBuffer() } satisfies StoredImport);
  await getJobs().enqueue({ kind: "source.read", where: "auto", params: { sourceId: source.id, how, title: `Reading “${source.title}”` } });
  return source;
}

/** A PDF the learner chose. Read by a job (see `addImport`). */
export const addPdf = (file: File, courseId?: string): Promise<Source> => addImport(file, "pdf", courseId);

/** A photo of a page or of notes. Read by a job (see `addImport`). */
export const addPhoto = (file: File, courseId?: string): Promise<Source> => addImport(file, "photo", courseId);

/** A web page: the cloud reads it with URL context (the only place that can browse), then it is chunked and indexed here. */
export async function addUrl(raw: string, courseId?: string, title?: string): Promise<Source> {
  const url = normaliseUrl(raw);
  if (!url) throw new Error("That does not look like a web address.");
  const source = await create({ id: newSourceId(), kind: "url", title: title?.trim().slice(0, 200) || new URL(url).hostname, url, courseId });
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

/** What is stored from a source, as one text: its passages in order (the raw text while it is still being read). */
export async function sourceText(sourceId: string): Promise<string> {
  const passages = await db.passages.where("sourceId").equals(sourceId).sortBy("ord");
  if (passages.length > 0) return passages.map((p) => p.text).join("\n\n");
  return (await db.sourceTexts.get(sourceId))?.text ?? "";
}

/** Read a web page or run a search again, into the same source: its passages are replaced when the new text is in. */
export async function rereadSource(source: Pick<Source, "id" | "kind" | "url" | "title">): Promise<void> {
  if (source.kind === "url" && source.url) {
    await db.sources.update(source.id, { status: "pending" });
    await getJobs().enqueue({ kind: "web.fetch", where: "cloud", params: { sourceId: source.id, url: source.url, title: `Reading ${source.title.slice(0, 60)}` } });
  } else if (source.kind === "search") {
    await db.sources.update(source.id, { status: "pending" });
    await getJobs().enqueue({ kind: "web.search", where: "cloud", params: { sourceId: source.id, query: source.title, title: `Searching the web: ${source.title.slice(0, 60)}` } });
  } else {
    throw new Error("Only web pages and searches can be read again.");
  }
}

/** Remove a source, its passages and its place in the index. */
export async function deleteSource(id: string): Promise<void> {
  const ids = (await db.passages.where("sourceId").equals(id).primaryKeys()) as string[];
  await db.transaction("rw", db.sources, db.passages, db.sourceTexts, async () => {
    await db.passages.where("sourceId").equals(id).delete();
    await db.sourceTexts.delete(id);
    await db.sources.delete(id);
  });
  await db.kv.delete(importFileKey(id));
  await removeSearchEntry(id);
  await bm25Retriever.remove(ids);
}
