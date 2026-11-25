import { KernelError, type Part, type RunTarget, type Task, type TaskWait } from "@learning-os/kernel";
import { z } from "zod";
import pageRead from "../../../../../../prompts/tutor/page-read.json";
import { runTask } from "@/kernel/runtime";
import { COMMON, PromptFileSchema } from "@/kernel/tutor/tutorPrompts";

/**
 * Turning a PDF, a scan or a photo into text for the library. A PDF with its own text is read in the browser (nothing leaves
 * the device). A photo or a scanned page is read by a model through the Kernel, kind `source.read` (reads the text of a
 * page picture): on the device when its model is ready, otherwise in the cloud. The result is plain text that goes through the
 * same passage splitting and indexing as any other source.
 */

const PAGE_READ = PromptFileSchema.extend({ template: z.string().min(1) }).parse(pageRead);

export interface Photo {
  mimeType: "image/png" | "image/jpeg";
  base64: string;
}

/** Pages read from the PDF's own text, or as pictures, are capped so one file cannot hold the app for minutes. */
export const MAX_PDF_PAGES = 60;
export const MAX_SCANNED_PAGES = 12;
/** Fewer characters per page than this on average means the PDF is a scan, not text. */
export const TEXT_LAYER_MIN_CHARS = 120;
export const MAX_SIDE = 1600;

export class ReadError extends Error {}

/** Where the reading ran, counted per image. */
export interface Where {
  device: number;
  cloud: number;
}

export const pageReadTask = (photo: Photo, signal?: AbortSignal, onWait?: (wait: TaskWait | undefined) => void): Task => {
  const parts: Part[] = [{ type: "text", text: PAGE_READ.template }, { type: "image", mimeType: photo.mimeType, base64: photo.base64 }];
  return { kind: "source.read", system: `${COMMON.system}\n\n${PAGE_READ.system}`, parts, maxOutputTokens: PAGE_READ.maxOutputTokens ?? 1500, signal, ...(onWait ? { onWait } : {}) };
};

/** The model's answer as page text, or null when it said the page had none. */
export function parsePageText(raw: string): string | null {
  const text = raw
    .trim()
    .replace(/^```[a-z]*\n?|```$/gi, "")
    .trim();
  if (text.length < 8 || /^unreadable\b/i.test(text)) return null;
  return text;
}

/** Join page texts with page markers so a passage can say where it came from. Pages with no text are left out. */
export function joinPages(pages: readonly (string | null)[]): string {
  return pages
    .map((t, i) => (t && t.trim() ? `[Page ${i + 1}]\n${t.trim()}` : ""))
    .filter(Boolean)
    .join("\n\n");
}

/** True when a PDF has enough text of its own to be read as text. */
export function hasTextLayer(pageTexts: readonly string[]): boolean {
  if (pageTexts.length === 0) return false;
  const chars = pageTexts.reduce((sum, t) => sum + t.length, 0);
  return chars / pageTexts.length >= TEXT_LAYER_MIN_CHARS;
}

function count(tally: Where, target: RunTarget) {
  if (target === "device") tally.device += 1;
  else tally.cloud += 1;
}

function blockedMessage(code: string): string {
  if (code === "device-only") return "This workspace keeps work on the device, and the on-device model is not ready to read images.";
  return "Reading an image needs the on-device model or the cloud, and neither can take it right now.";
}

/** Read one image with a model. Throws a plain-words ReadError when the Kernel refuses or there is no way to read it now. */
export async function readImage(photo: Photo, tally: Where, signal?: AbortSignal, onWait?: (wait: TaskWait | undefined) => void): Promise<string | null> {
  let result;
  try {
    result = await runTask({ ...pageReadTask(photo, signal, onWait), queueIfOffline: false });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof KernelError) throw new ReadError(blockedMessage(error.code));
    throw new ReadError("The image could not be read. If you are offline, the on-device model has to be ready for this.");
  }
  if (result.status !== "done") throw new ReadError("Waiting for a connection. Try again when you are online.");
  count(tally, result.trace.target);
  return parsePageText(result.text);
}

// ------------------------------------------------------------------ images

async function canvasToPhoto(canvas: HTMLCanvasElement): Promise<Photo> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new ReadError("The image could not be encoded.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { mimeType: "image/jpeg", base64: btoa(binary) };
}

/** A picked image scaled down and encoded as JPEG. Browser only. */
export async function preparePhoto(file: File): Promise<Photo> {
  if (!file.type.startsWith("image/")) throw new ReadError("That is not an image.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ReadError("That image could not be opened.");
  }
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await canvasToPhoto(canvas);
  } finally {
    bitmap.close();
  }
}

// ------------------------------------------------------------------ pdf

export interface PdfRead {
  text: string;
  pages: number;
  /** "text": the PDF's own text. "scan": read from page pictures by a model. */
  how: "text" | "scan";
  /** Set when the file was cut to the page limit. */
  truncatedFrom?: number;
}

/** Read a PDF in the browser with pdf.js. A scanned one is drawn page by page and each page is read by a model. */
export async function readPdf(file: File, onProgress: (label: string) => void, tally: Where, signal?: AbortSignal, onWait?: (wait: TaskWait | undefined) => void): Promise<PdfRead> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const loading = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  let doc;
  try {
    doc = await loading.promise;
  } catch {
    await loading.destroy();
    throw new ReadError("That PDF could not be opened. It may be damaged or locked with a password.");
  }
  try {
    const total = doc.numPages;
    const pageCount = Math.min(total, MAX_PDF_PAGES);
    const texts: string[] = [];
    for (let n = 1; n <= pageCount; n += 1) {
      onProgress(`reading page ${n} of ${pageCount}`);
      const content = await (await doc.getPage(n)).getTextContent();
      texts.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" ").replace(/\s+/g, " ").trim());
    }
    if (hasTextLayer(texts)) return { text: joinPages(texts), pages: pageCount, how: "text", ...(total > pageCount ? { truncatedFrom: total } : {}) };

    const scanned = Math.min(pageCount, MAX_SCANNED_PAGES);
    const pages: (string | null)[] = [];
    for (let n = 1; n <= scanned; n += 1) {
      if (signal?.aborted) throw new DOMException("stopped", "AbortError");
      onProgress(`reading page ${n} of ${scanned} from its picture`);
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2, MAX_SIDE / Math.max(base.width, base.height)) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const photo = await canvasToPhoto(canvas);
      canvas.width = canvas.height = 0;
      pages.push(await readImage(photo, tally, signal, onWait));
    }
    return { text: joinPages(pages), pages: scanned, how: "scan", ...(total > scanned ? { truncatedFrom: total } : {}) };
  } finally {
    await loading.destroy();
  }
}
