import type { SourceInput } from "@learning-os/pack-builder";

/** The most pages of one PDF a build reads. A bigger PDF is cut and the row says so. */
export const MAX_PDF_PAGES = 60;
export const MAX_PDF_BYTES = 50 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/** Longest side of a photo of notes, after it is shrunk for the build. */
const IMAGE_MAX_SIDE = 1800;

/** One row of the "Sources" list on New pack. */
export interface SourceRow {
  id: string;
  kind: "pdf" | "image" | "text";
  name: string;
  status: "reading" | "ready" | "error";
  /** "38 pages · Ready", "Photo of notes · Ready". */
  meta: string;
  /** Said calmly, in the row, linked to its remove button. */
  error?: string;
  source?: SourceInput;
}

export type FileKind = "pdf" | "image" | { unsupported: string };

export const FILE_ERRORS = {
  zip: "Zip files can't be read. Add the files inside it instead.",
  media: "Audio and video files can't be read yet. Add a PDF, photos of the notes or pasted text.",
  other: "This kind of file can't be read. Add a PDF, photos of notes or pasted text.",
  tooLargePdf: "This PDF is too large to read in one go. Split it into smaller files.",
  tooLargeImage: "This photo is too large. Take it again at a lower size.",
  unreadable: "This file couldn't be read. Check that it opens on this device, then add it again.",
} as const;

export function classifyFile(file: { name: string; type: string; size: number }): FileKind {
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return file.size > MAX_PDF_BYTES ? { unsupported: FILE_ERRORS.tooLargePdf } : "pdf";
  if (file.type.startsWith("image/") || /\.(png|jpe?g|webp|heic)$/.test(name)) return file.size > MAX_IMAGE_BYTES ? { unsupported: FILE_ERRORS.tooLargeImage } : "image";
  if (/zip|compressed/.test(file.type) || /\.(zip|rar|7z|tar|gz)$/.test(name)) return { unsupported: FILE_ERRORS.zip };
  if (file.type.startsWith("video/") || file.type.startsWith("audio/") || /\.(mp4|mov|mkv|mp3|m4a|wav)$/.test(name)) return { unsupported: FILE_ERRORS.media };
  return { unsupported: FILE_ERRORS.other };
}

/** Whether a build must use the cloud because of what was added: a PDF or a photo is read there, never on the device. */
export function needsCloudReading(rows: readonly SourceRow[]): boolean {
  return rows.some((row) => row.kind !== "text");
}

/** All the text the device could read: pasted text only. A PDF read as text still goes to the cloud. */
export function pastedText(rows: readonly SourceRow[]): string {
  return rows
    .filter((row) => row.kind === "text" && row.source?.kind === "text")
    .map((row) => (row.source as Extract<SourceInput, { kind: "text" }>).text)
    .join("\n\n");
}

export const canBuild = (rows: readonly SourceRow[]): boolean => rows.some((r) => r.status === "ready") && !rows.some((r) => r.status !== "ready");

export const pasteRow = (text: string): SourceRow | null => {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const words = trimmed.split(/\s+/).length;
  return {
    id: "pasted",
    kind: "text",
    name: "Pasted text",
    status: "ready",
    meta: `${words} ${words === 1 ? "word" : "words"} · Ready`,
    source: { kind: "text", id: "pasted", title: "Pasted text", text: trimmed },
  };
};

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** A photo as one JPEG page, shrunk so a few of them stay under the request limit. */
export async function readImage(file: File, id: string): Promise<SourceInput> {
  let blob: Blob = file;
  let mimeType: "image/png" | "image/jpeg" = file.type === "image/png" ? "image/png" : "image/jpeg";
  if (typeof createImageBitmap === "function" && typeof document !== "undefined") {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
    if (jpeg) {
      blob = jpeg;
      mimeType = "image/jpeg";
    }
    canvas.width = canvas.height = 0;
  } else if (file.type !== "image/png" && file.type !== "image/jpeg") {
    throw new Error("This image type can't be read here.");
  }
  return { kind: "pages", id, title: file.name.replace(/\.[^.]+$/, ""), pages: [{ page: 1, mimeType, base64: toBase64(new Uint8Array(await blob.arrayBuffer())) }] };
}

/** A fresh pack id from the title: readable, valid for the pack schema, and unique enough inside one workspace. */
export function newPackId(title: string, random: () => number = Math.random): string {
  const base = title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  const suffix = Math.floor(random() * 36 ** 4)
    .toString(36)
    .padStart(4, "0");
  return `${base || "pack"}-${suffix}`;
}
