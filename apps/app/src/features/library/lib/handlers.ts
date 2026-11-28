import { MAX_ATTEMPTS, NoRetryError, type JobContext, type JobHandler, type JobRuntime } from "@learning-os/jobs";
import { runStructured } from "@learning-os/kernel";
import { z } from "zod";
import { db, getKv } from "@/data/db";
import { publishJobWait } from "@/jobs/waits";
import { runTask, trackedKernel } from "@/kernel/runtime";
import { saveSearchEntry } from "@/components/SearchSuggestions";
import { cpu } from "@/workers/cpu";
import { PAGE_DIGEST_RULES, THIN_DIGEST_CHARS } from "@/agent/web";
import { ReadError, preparePhoto, readImage, readPdf, type Where } from "./read";
import { bm25Retriever } from "./retriever";
import { importFileKey, type StoredImport } from "./sources";

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Mark a source failed with the reason, and fail the job so the tray shows it and offers a retry. `final`: trying again cannot help, so the job stops at once. */
async function fail(ctx: Pick<JobContext, "job">, sourceId: string, message: string, final = false): Promise<never> {
  // The row says "failed" only when the job is truly done trying: while it will retry (backoff) the source stays as it was.
  if (final || ctx.job.attempts >= MAX_ATTEMPTS) await db.sources.update(sourceId, { status: "failed" });
  throw final ? new NoRetryError(message) : new Error(message);
}

const whereNote = (tally: Where): string =>
  tally.device + tally.cloud === 0 ? "Read in your browser." : tally.cloud === 0 ? "Read by the on-device model." : tally.device === 0 ? "Read by the cloud." : "Read by the on-device model and the cloud.";

/**
 * Read an added PDF or photo into text (kind `source.read`), then hand it to `source.ingest`. The file waits in the database
 * until this succeeds, so a retry from the tray reads it again; it is removed once its text is stored. Waits the Kernel reports
 * (pacing, retries) show in the tray.
 */
export const readSource: JobHandler = async (ctx) => {
  const sourceId = str(ctx.job.params.sourceId);
  const how = str(ctx.job.params.how);
  const source = await db.sources.get(sourceId);
  if (!source) return "gone";
  const stored = await getKv<StoredImport | null>(importFileKey(sourceId), null);
  if (!stored) {
    // A restart after the text was stored: the file is gone on purpose.
    if ((await db.sourceTexts.get(sourceId)) || source.status === "ready") return "read";
    return fail(ctx, sourceId, "The file is no longer on this device. Add it again.", true);
  }
  await db.sources.update(sourceId, { status: "pending" });
  const file = new File([stored.bytes], stored.name, { type: stored.type });
  const tally: Where = { device: 0, cloud: 0 };
  const onWait = (wait: Parameters<typeof publishJobWait>[1]) => publishJobWait(ctx.job.id, wait);
  let text = "";
  let note = "";
  try {
    if (how === "photo") {
      ctx.report({ done: 0, total: 1, label: "preparing the photo" });
      const photo = await preparePhoto(file);
      ctx.report({ done: 0, total: 1, label: "reading the photo" });
      text = (await readImage(photo, tally, ctx.signal, onWait)) ?? "";
      if (!text) throw new ReadError("No readable text was found in that photo. Try a sharper one, with the page filling the frame.");
      note = whereNote(tally);
    } else {
      const read = await readPdf(file, (label) => ctx.report({ done: 0, total: 0, label }), tally, ctx.signal, onWait);
      text = read.text;
      const cut = read.truncatedFrom ? ` Only the first ${read.pages} of ${read.truncatedFrom} pages were read.` : "";
      note = `${read.pages} pages. ${whereNote(tally)}${cut}`;
    }
    if (!text.trim()) throw new ReadError("No readable text was found.");
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    return fail(ctx, sourceId, error instanceof ReadError ? error.message : error instanceof Error ? error.message : "The file could not be read.");
  } finally {
    publishJobWait(ctx.job.id, undefined);
  }
  await db.transaction("rw", db.sourceTexts, db.kv, async () => {
    await db.sourceTexts.put({ sourceId, text: text.slice(0, 2_000_000) });
    await db.kv.delete(importFileKey(sourceId));
  });
  await ctx.checkpoint("read");
  await ctx.enqueueChild({ kind: "source.ingest", where: "device", params: { sourceId, title: `Reading “${source.title}”` } });
  return note;
};

/** Chunk the stored text, keep the passages, index them. Idempotent: a restarted job replaces the same passages (same ids). */
export const ingest: JobHandler = async (ctx) => {
  const sourceId = str(ctx.job.params.sourceId);
  const source = await db.sources.get(sourceId);
  if (!source) return "gone";
  const row = await db.sourceTexts.get(sourceId);
  const text = row?.text.trim() ?? "";
  if (!text) {
    // A restart after the text was already chunked: nothing more to do.
    if (source.status === "ready") return "ready";
    return fail(ctx, sourceId, "There was no text to read in this source.", true);
  }
  ctx.report({ done: 0, total: 3, label: "splitting into passages" });
  const passages = await cpu("chunk", { sourceId, text });
  if (ctx.signal.aborted) return "stopped";
  if (passages.length === 0) return fail(ctx, sourceId, "No readable text was found.");
  await ctx.checkpoint("chunked");
  ctx.report({ done: 1, total: 3, label: "saving" });
  await db.transaction("rw", db.passages, db.sources, db.sourceTexts, async () => {
    await db.passages.where("sourceId").equals(sourceId).delete();
    await db.passages.bulkPut(passages);
    await db.sources.update(sourceId, { passageCount: passages.length, status: "ready" });
    await db.sourceTexts.delete(sourceId);
  });
  ctx.report({ done: 2, total: 3, label: "indexing" });
  await bm25Retriever.index(passages);
  ctx.report({ done: 3, total: 3 });
  // The summary is nice to have and runs apart, on the device, so a slow model never holds the source back.
  await ctx.enqueueChild({ kind: "source.digest", where: "device", params: { sourceId, title: `Summarising “${source.title}”` } });
  return { passages: passages.length };
};

const DigestSchema = z.object({ digest: z.string().min(10).max(600), keyTerms: z.array(z.string().min(1).max(60)).max(12) });

/** Three lines on what a source is, and its key terms, written on the device. A failure leaves the source without a digest, still usable. */
export const digest: JobHandler = async (ctx) => {
  try {
    return await writeDigest(ctx);
  } catch (error) {
    // The summary is optional: a failure here must not show up as a stopped job. The source stays searchable without it.
    if (ctx.signal.aborted) throw error;
    return "skipped";
  }
};

const writeDigest: JobHandler = async (ctx) => {
  const sourceId = str(ctx.job.params.sourceId);
  const source = await db.sources.get(sourceId);
  const kernel = trackedKernel();
  // On the device when its model is ready; without one (a guest's browser, say) the Kernel sends it to the cloud as paced
  // background work (D1). Offline with no model it is skipped: the source is still searchable without a summary.
  if (!source || !kernel) return "skipped";
  const passages = await db.passages.where("sourceId").equals(sourceId).limit(6).toArray();
  if (passages.length === 0) return "skipped";
  const schema = z.toJSONSchema(DigestSchema) as Record<string, unknown>;
  delete schema.$schema;
  const result = await runStructured(
    kernel,
    {
      kind: "source.digest",
      urgency: "background",
      queueIfOffline: false,
      schema,
      maxOutputTokens: 300,
      signal: ctx.signal,
      system: "You describe a document for a student's library. Be faithful to the text. Answer with JSON only.",
      parts: [
        {
          type: "text",
          text: `Title: ${source.title}\n\nText (the start of it):\n"""\n${passages.map((p) => p.text).join("\n\n").slice(0, 4000)}\n"""\n\nReturn {"digest": "two or three plain sentences on what this is and who it is for", "keyTerms": [up to 8 important terms]}.`,
        },
      ],
    },
    DigestSchema,
    { escalate: false },
  );
  if (result.status !== "done") return "skipped";
  await db.sources.update(sourceId, { digest: result.value.digest, keyTerms: result.value.keyTerms });
  return result.runs.at(-1)?.trace.target === "cloud" ? "Summarised in the cloud" : "Summarised on this device";
};

/** The grounded answer must be long enough to be one: an empty or one-line reply is a failed search, said plainly. */
const MIN_ANSWER = 40;

/** What a page reader says when it was refused: the exact sentinel, or a short sentence of its own ("I could not open the page..."). Such an answer is not the page. */
const UNREADABLE = /^(COULD NOT READ|I (could not|couldn't|was not able to|was unable to|am unable to|cannot|can't) (open|read|access|browse|retrieve|fetch|load))/i;
const UNREADABLE_WORDS = "That page could not be read: the AI's page reader was refused, or the page needs a sign-in. Paste its text into a note instead.";

/** Sections a first read covers; a longer page is read in more parts, this many sections each. */
export const SECTIONS_PER_PART = 10;
const MAX_PARTS = 5;
const MORE = /^\s*MORE SECTIONS:\s*(.+)$/im;

/** Split a digest from the line that lists the sections it did not cover. */
export function splitMore(text: string): { body: string; more: string[] } {
  const m = MORE.exec(text);
  if (!m) return { body: text.trim(), more: [] };
  const more = m[1]!
    .split("|")
    .map((h) => h.trim())
    .filter(Boolean)
    .slice(0, SECTIONS_PER_PART * (MAX_PARTS - 1));
  return { body: text.replace(MORE, "").trim(), more };
}

/**
 * Read a page with the cloud's URL context and keep a complete, section-by-section digest of it. A word-for-word copy is
 * blocked as RECITATION (#337), so the model writes every section in its own words, keeping the facts. A long page is read
 * in parts: the first read covers the first sections and lists the rest, which are read in groups. No output limit is set:
 * a limit shared with the model's own thinking is what made the earlier research come back empty with no error.
 */
export const fetchPage: JobHandler = async (ctx) => {
  const sourceId = str(ctx.job.params.sourceId);
  const url = str(ctx.job.params.url);
  ctx.report({ done: 0, total: 3, label: "reading the page" });
  const read = (prompt: string) =>
    runTask({
      kind: "web.fetch",
      urlContext: true,
      urgency: "background",
      // The job runtime retries and the tray offers Try again: the Kernel must not also hold the call in its own queue.
      queueIfOffline: false,
      signal: ctx.signal,
      system: "You read web pages for a student. Be faithful to the page. Do not add facts it does not contain.",
      parts: [{ type: "text", text: prompt }],
    });
  let result;
  try {
    result = await read(
      `Read this page: ${url}

First line: the page title. Then: ${PAGE_DIGEST_RULES}
If the page has more than ${SECTIONS_PER_PART} sections, cover only the first ${SECTIONS_PER_PART}, then end with one last line: MORE SECTIONS: the remaining headings in order, separated by " | ".
If you cannot read the page, say exactly: COULD NOT READ.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "The page could not be read.";
    // A blocked answer (RECITATION) is the same every time: no second and third call.
    return fail(ctx, sourceId, message, /recitation/i.test(message));
  }
  if (result.status !== "done") throw new Error("Waiting for a connection.");
  const text = result.text.trim();
  if (text.length < MIN_ANSWER || /COULD NOT READ/i.test(text) || (text.length < 600 && UNREADABLE.test(text))) return fail(ctx, sourceId, UNREADABLE_WORDS, true);
  const [first = "", ...rest] = text.split("\n");
  let { body, more } = splitMore(rest.join("\n").trim() || text);
  // A paragraph for a whole article is a summary, not a digest: ask once more, saying so. The longer of the two is kept.
  if (body.length < THIN_DIGEST_CHARS && more.length === 0 && !ctx.signal.aborted) {
    ctx.report({ done: 1, total: 3, label: "reading the page in more detail" });
    try {
      const again = await read(
        `Read this page: ${url}\n\nYou described this page in only ${body.split(/\s+/).length} words. Unless the page itself is that short, write the full digest now. ${PAGE_DIGEST_RULES}\nIf the page has more than ${SECTIONS_PER_PART} sections, cover only the first ${SECTIONS_PER_PART}, then end with one last line: MORE SECTIONS: the remaining headings in order, separated by " | ".\nDo not write the page title.`,
      );
      if (again.status === "done") {
        const second = splitMore(again.text.trim());
        if (second.body.length > body.length) ({ body, more } = second);
      }
    } catch (error) {
      if (ctx.signal.aborted) throw error;
    }
  }
  const parts = [body];
  let missed = 0;
  for (let i = 0; i < more.length; i += SECTIONS_PER_PART) {
    if (ctx.signal.aborted) return "stopped";
    const group = more.slice(i, i + SECTIONS_PER_PART);
    ctx.report({ done: 1, total: 3, label: `reading part ${parts.length + 1} of ${1 + Math.ceil(more.length / SECTIONS_PER_PART)}` });
    try {
      const next = await read(`Read this page: ${url}

Cover only these sections of it, in order: ${group.join(" | ")}.
${PAGE_DIGEST_RULES}
Do not write the page title.`);
      if (next.status === "done" && next.text.trim().length >= MIN_ANSWER) parts.push(splitMore(next.text).body);
      else missed += group.length;
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      missed += group.length;
    }
  }
  const digest = parts.join("\n\n") + (missed ? `\n\n(${missed} sections of the page could not be read: ${more.slice(-missed).slice(0, 5).join(", ")}${missed > 5 ? "…" : ""}.)` : "");
  await db.transaction("rw", db.sources, db.sourceTexts, async () => {
    await db.sourceTexts.put({ sourceId, text: digest });
    await db.sources.update(sourceId, { title: first.replace(/^#+\s*/, "").slice(0, 200) || new URL(url).hostname });
  });
  await ctx.checkpoint("fetched");
  await ctx.enqueueChild({ kind: "source.ingest", where: "device", params: { sourceId, title: "Reading the page" } });
  return parts.length > 1 ? `read in ${parts.length} parts` : "fetched";
};

/** A grounded web search: the answer becomes the source's text and the sources it rests on are kept with it. */
export const webSearch: JobHandler = async (ctx) => {
  const sourceId = str(ctx.job.params.sourceId);
  const query = str(ctx.job.params.query);
  ctx.report({ done: 0, total: 3, label: "searching" });
  let result;
  try {
    result = await runTask({
      kind: "web.search",
      searchGrounding: true,
      urgency: "background",
      queueIfOffline: false,
      signal: ctx.signal,
      system: "You research topics for a student with Google Search. Write a clear, factual summary of what the best sources say, in plain paragraphs. Do not invent facts or sources.",
      parts: [{ type: "text", text: `Topic: ${query}\n\nSummarise what the sources say, in four to eight short paragraphs.` }],
    });
  } catch (error) {
    return fail(ctx, sourceId, error instanceof Error ? error.message : "The search did not work.");
  }
  if (result.status !== "done") throw new Error("Waiting for a connection.");
  const text = result.text.trim();
  const sources = (result.groundingSources ?? []).filter((s) => /^https?:\/\//i.test(s.uri)).slice(0, 30);
  // The two failures that used to look like success: no answer, or an answer with nothing behind it.
  if (text.length < MIN_ANSWER) return fail(ctx, sourceId, "The search returned no answer. Try wording it differently.", true);
  if (sources.length === 0) return fail(ctx, sourceId, "The search found no sources to rest the answer on, so it was not saved.", true);
  await db.transaction("rw", db.sources, db.sourceTexts, async () => {
    await db.sourceTexts.put({ sourceId, text });
    await db.sources.update(sourceId, { grounding: sources.map((s) => ({ uri: s.uri, title: s.title?.slice(0, 200) })) });
  });
  await saveSearchEntry(sourceId, result.searchEntryPoint);
  await ctx.checkpoint("answered");
  await ctx.enqueueChild({ kind: "source.ingest", where: "device", params: { sourceId, title: "Reading the results" } });
  return { sources: sources.length };
};

export function registerLibraryJobs(jobs: Pick<JobRuntime, "register">): void {
  jobs.register("source.ingest", ingest);
  jobs.register("source.read", readSource);
  jobs.register("source.digest", digest);
  jobs.register("web.fetch", fetchPage);
  jobs.register("web.search", webSearch);
}
