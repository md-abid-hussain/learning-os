import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { SourceInput } from "@learning-os/pack-builder";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface PdfReading {
  source: SourceInput;
  pages: number;
  /** How the pages were read: from the PDF's own text, or as page images. */
  read: "text" | "images";
  /** Set when the PDF was cut to the page limit. */
  truncatedFrom?: number;
}

/** A PDF with at least this many characters of text per page on average is read as text, which is cheaper and exact. */
const TEXT_LAYER_MIN_CHARS_PER_PAGE = 300;
const IMAGE_SCALE = 1.4;
const IMAGE_QUALITY = 0.72;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * Split a PDF into pages in the browser with pdf.js (ADR-007). A PDF with a text layer becomes one text source with page
 * markers; a scan becomes one JPEG per page, which the pipeline groups into requests under the 20 MB limit.
 */
export async function readPdf(file: File, options: { id: string; maxPages: number; forceImages?: boolean }): Promise<PdfReading> {
  const loading = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await loading.promise;
  const total = doc.numPages;
  const count = Math.min(total, options.maxPages);
  const title = file.name.replace(/\.pdf$/i, "");
  const result = { pages: count, ...(total > count ? { truncatedFrom: total } : {}) };
  try {
    const texts: string[] = [];
    for (let n = 1; n <= count; n += 1) {
      const content = await (await doc.getPage(n)).getTextContent();
      texts.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" ").replace(/\s+/g, " ").trim());
    }
    const chars = texts.reduce((sum, t) => sum + t.length, 0);
    if (!options.forceImages && chars / count >= TEXT_LAYER_MIN_CHARS_PER_PAGE) {
      return { ...result, read: "text", source: { kind: "text", id: options.id, title, text: texts.map((t, i) => `[Page ${i + 1}]\n${t}`).join("\n\n") } };
    }

    const pages: { page: number; mimeType: "image/jpeg"; base64: string }[] = [];
    for (let n = 1; n <= count; n += 1) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: IMAGE_SCALE });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", IMAGE_QUALITY));
      if (!blob) throw new Error(`Page ${n} could not be turned into an image.`);
      pages.push({ page: n, mimeType: "image/jpeg", base64: toBase64(new Uint8Array(await blob.arrayBuffer())) });
      canvas.width = canvas.height = 0;
    }
    return { ...result, read: "images", source: { kind: "pages", id: options.id, title, pages } };
  } finally {
    await loading.destroy();
  }
}
