import type { Photo } from "./flow";

/** The longest side sent to a model. A homework photo reads fine at this size, and it keeps the request small. */
export const MAX_SIDE = 1280;

export interface Prepared {
  photo: Photo;
  /** An object URL for the preview. The page revokes it when it is done with the photo. */
  previewUrl: string;
}

/**
 * A picked or captured image, scaled down and re-encoded as JPEG, with a preview URL. Browser only (it draws on a canvas);
 * rejects for a file that is not an image the browser can decode, and the screen then offers the typed alternative.
 */
export async function preparePhoto(file: File): Promise<Prepared> {
  if (!file.type.startsWith("image/")) throw new Error("not-an-image");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no-canvas");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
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
