import { NOTE_TEXT_MAX } from "@/data/notes";
import { KernelError, type Task } from "@learning-os/kernel";
import { getKernel, runTask } from "@/kernel/runtime";
import { pageReadTask, parsePageText, preparePhoto, readPdf, ReadError, type Photo, type Where } from "@/features/library/lib/read";

/**
 * A file as a note draft (C12): its text with the file name as the heading, for the learner to edit and save. PDF text is read
 * on this device with pdf.js (a scanned PDF's pages, and a photo, are read by a model through the Kernel); DOCX is unzipped and
 * read here; TXT and MD are taken as they are. Nothing is saved until the learner presses Save, and a saved note goes only to the
 * personal database, like any typed note.
 */

export const IMPORT_ACCEPT = ".pdf,.docx,.txt,.md,.markdown,image/*,application/pdf,text/plain,text/markdown";

export type ImportKind = "pdf" | "docx" | "text" | "image";

export function importKind(file: Pick<File, "name" | "type">): ImportKind | null {
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (name.endsWith(".docx")) return "docx";
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("text/") || /\.(txt|md|markdown)$/.test(name)) return "text";
  return null;
}

export interface ImportedDraft {
  text: string;
  /** Set when the file held more than one note can: the draft keeps the start. */
  trimmed: boolean;
}

const HEAD_ROOM = 400;

/** The draft from a file's name and text: a heading with the name, then the text, cut to what one note holds. */
export function draftFrom(fileName: string, body: string): ImportedDraft {
  const title = fileName.replace(/\.[a-z0-9]{1,8}$/i, "").replace(/[_]+/g, " ").trim() || fileName;
  const clean = body.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const room = NOTE_TEXT_MAX - HEAD_ROOM - title.length;
  const trimmed = clean.length > room;
  const kept = trimmed ? `${clean.slice(0, room).replace(/\s+\S*$/, "")}\n\n_The file goes on; this note keeps the start. Add the whole file to the Library to ask about all of it._` : clean;
  return { text: `# ${title}\n\n_From the file ${fileName}_\n\n${kept}`, trimmed };
}

// ------------------------------------------------------------------ docx

/** The entries of a zip file (a DOCX is one), read with the browser's own inflate. Enough for `word/document.xml`. */
async function unzipEntry(bytes: Uint8Array, wanted: string): Promise<Uint8Array | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory: signature 0x06054b50, within the last 64 KB.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  for (let n = 0; n < count && at + 46 <= bytes.length; n += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) return null;
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    if (name === wanted) {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      if (method === 0) return data;
      if (method !== 8 || typeof DecompressionStream === "undefined") return null;
      const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    at += 46 + nameLength + extra + comment;
  }
  return null;
}

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

/** A DOCX's `document.xml` as Markdown: headings as `#`, list paragraphs as `-`, tables as rows of cells. */
export function docxXmlToMarkdown(xml: string): string {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const body = doc.getElementsByTagNameNS(W, "body")[0];
  if (!body) return "";
  const paragraphText = (p: Element) =>
    [...p.getElementsByTagNameNS(W, "*")]
      .map((el) => (el.localName === "t" ? el.textContent ?? "" : el.localName === "tab" ? "\t" : el.localName === "br" ? "\n" : ""))
      .join("")
      .trim();
  const lines: string[] = [];
  for (const node of [...body.children]) {
    if (node.localName === "p") {
      const text = paragraphText(node);
      if (!text) continue;
      const style = node.getElementsByTagNameNS(W, "pStyle")[0]?.getAttributeNS(W, "val") ?? node.getElementsByTagNameNS(W, "pStyle")[0]?.getAttribute("w:val") ?? "";
      const heading = /^(?:heading|berschrift|titre)\s*(\d)$/i.exec(style.replace(/[^a-z0-9]/gi, " ").trim()) ?? (/^title$/i.test(style) ? ["", "1"] : null);
      const listed = node.getElementsByTagNameNS(W, "numPr").length > 0;
      lines.push(heading ? `${"#".repeat(Math.min(Number(heading[1]) + 1, 4))} ${text}` : listed ? `- ${text}` : text);
    } else if (node.localName === "tbl") {
      for (const row of [...node.getElementsByTagNameNS(W, "tr")]) {
        const cells = [...row.getElementsByTagNameNS(W, "tc")].map((c) => [...c.getElementsByTagNameNS(W, "p")].map(paragraphText).join(" ").trim());
        if (cells.some(Boolean)) lines.push(`| ${cells.join(" | ")} |`);
      }
    }
  }
  return lines.join("\n\n");
}

export async function readDocx(file: Blob): Promise<string> {
  const xml = await unzipEntry(new Uint8Array(await file.arrayBuffer()), "word/document.xml");
  if (!xml) throw new ReadError("That Word file could not be opened. Save it as .docx or PDF and try again.");
  return docxXmlToMarkdown(new TextDecoder().decode(xml));
}

// ------------------------------------------------------------------ photos

/** A photo of notes or a page, read on the cloud vision model (better with handwriting) unless the cloud can't be used now. */
export function photoReadTask(photo: Photo, plan: (task: Task) => { action: string; target?: string } = (t) => getKernel()?.plan(t) ?? { action: "none" }, signal?: AbortSignal): Task {
  const plain = { ...pageReadTask(photo, signal), queueIfOffline: false };
  const cloud: Task = { ...plain, needs: ["learner-chose-cloud"], urgency: "interactive" };
  const planned = plan(cloud);
  return planned.action === "run" && planned.target === "cloud" ? cloud : plain;
}

async function readPhotoText(file: File, signal?: AbortSignal): Promise<string | null> {
  const photo = await preparePhoto(file);
  try {
    const result = await runTask(photoReadTask(photo, undefined, signal));
    if (result.status !== "done") throw new ReadError("Reading a photo needs a connection. Try again when you are online.");
    return parsePageText(result.text);
  } catch (error) {
    if (error instanceof ReadError || signal?.aborted) throw error;
    if (error instanceof KernelError && error.code === "CLOUD_LIMIT_REACHED") throw new ReadError("Today's cloud allowance is used up, so the photo can't be read now.");
    throw new ReadError("The photo could not be read. Try again, or type the note.");
  }
}

// ------------------------------------------------------------------ any file

export async function importFile(file: File, onProgress: (label: string) => void = () => {}, signal?: AbortSignal): Promise<ImportedDraft> {
  const kind = importKind(file);
  if (!kind) throw new ReadError("That kind of file can't be imported. Use a PDF, Word (.docx), text, Markdown or a photo.");
  const tally: Where = { device: 0, cloud: 0 };
  let body: string | null;
  if (kind === "text") body = await file.text();
  else if (kind === "docx") body = await readDocx(file);
  else if (kind === "pdf") body = (await readPdf(file, onProgress, tally, signal)).text;
  else {
    onProgress("Reading the photo…");
    body = await readPhotoText(file, signal);
  }
  if (!body?.trim()) throw new ReadError("No text was found in that file.");
  return draftFrom(file.name, body);
}
