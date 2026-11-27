import type { Photo } from "./flow";

/** The longest side sent to a model. A homework photo reads fine at this size, and it keeps the request small. */
export const MAX_SIDE = 1280;

/** A part of the photo, as fractions of its width and height (0 to 1). */
export interface CropBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A crop box kept inside the photo; null when it is too small to mean anything (a click, not a drag). */
export function clampCrop(box: CropBox): CropBox | null {
  const x = Math.min(Math.max(box.w < 0 ? box.x + box.w : box.x, 0), 1);
  const y = Math.min(Math.max(box.h < 0 ? box.y + box.h : box.y, 0), 1);
  const w = Math.min(Math.abs(box.w), 1 - x);
  const h = Math.min(Math.abs(box.h), 1 - y);
  return w < 0.04 || h < 0.04 ? null : { x, y, w, h };
}

export interface Prepared {
  photo: Photo;
  /** An object URL for the preview. The page revokes it when it is done with the photo. */
  previewUrl: string;
}

/**
 * A picked or captured image, scaled down and re-encoded as JPEG, with a preview URL. Browser only (it draws on a canvas);
 * rejects for a file that is not an image the browser can decode, and the screen then offers the typed alternative.
 */
export async function preparePhoto(file: Blob, crop?: CropBox | null): Promise<Prepared> {
  if (!file.type.startsWith("image/")) throw new Error("not-an-image");
  const bitmap = await createImageBitmap(file);
  try {
    const box = crop ? clampCrop(crop) : null;
    const sx = box ? Math.round(box.x * bitmap.width) : 0;
    const sy = box ? Math.round(box.y * bitmap.height) : 0;
    const sw = box ? Math.max(1, Math.round(box.w * bitmap.width)) : bitmap.width;
    const sh = box ? Math.max(1, Math.round(box.h * bitmap.height)) : bitmap.height;
    const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no-canvas");
    context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", 0.85));
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    return { photo: { mimeType: "image/jpeg", base64 }, previewUrl: URL.createObjectURL(blob) };
  } finally {
    bitmap.close();
  }
}
