import { AUDIO_MAX_CHUNKS, CHUNK_PAYLOAD_MAX_BYTES, sha256HexOf } from "@learning-os/schema";

/**
 * An audio file in Firestore pieces. Each piece is a document of at most 900 KB (the limit is 1 MiB); a lesson of several
 * minutes at the Opus rate the app uses is one to three pieces. The pieces carry their own checksum and the file carries one
 * over everything, so a piece that is missing, swapped or cut short is found before anything plays.
 */

/** A little under the limit, so the document's other fields and overhead always fit. */
export const AUDIO_CHUNK_BYTES = 800 * 1024;

export class AudioChunkError extends Error {
  constructor(
    readonly code: "too-long" | "missing" | "corrupt",
    message: string,
  ) {
    super(message);
    this.name = "AudioChunkError";
  }
}

export interface AudioPiece {
  index: number;
  payload: Uint8Array;
  bytes: number;
  checksum: string;
}

/** Cut a file into pieces. A file that would need more than the lesson limit throws `too-long`. */
export async function splitAudio(file: Uint8Array, size = AUDIO_CHUNK_BYTES): Promise<{ pieces: AudioPiece[]; checksum: string }> {
  if (file.length === 0) throw new AudioChunkError("corrupt", "There is no audio.");
  if (size > CHUNK_PAYLOAD_MAX_BYTES) throw new RangeError("A piece cannot be larger than a chunk.");
  const count = Math.ceil(file.length / size);
  if (count > AUDIO_MAX_CHUNKS) throw new AudioChunkError("too-long", "This lesson is longer than one lesson can be.");
  const pieces: AudioPiece[] = [];
  for (let i = 0; i < count; i++) {
    const payload = file.slice(i * size, (i + 1) * size);
    pieces.push({ index: i, payload, bytes: payload.length, checksum: await sha256HexOf(payload) });
  }
  return { pieces, checksum: await sha256HexOf(file) };
}

/** Put the pieces back together and check them against the lesson's size and checksum. */
export async function joinAudio(pieces: readonly { index: number; payload: Uint8Array; checksum?: string }[], expected: { chunkCount: number; bytes: number; checksum: string }): Promise<Uint8Array> {
  const byIndex = new Map(pieces.map((p) => [p.index, p]));
  const parts: Uint8Array[] = [];
  for (let i = 0; i < expected.chunkCount; i++) {
    const piece = byIndex.get(i);
    if (!piece) throw new AudioChunkError("missing", `Piece ${i} of the audio is missing.`);
    if (piece.checksum !== undefined && piece.checksum !== (await sha256HexOf(piece.payload))) throw new AudioChunkError("corrupt", `Piece ${i} failed its checksum.`);
    parts.push(piece.payload);
  }
  const file = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    file.set(p, at);
    at += p.length;
  }
  if (file.length !== expected.bytes || (await sha256HexOf(file)) !== expected.checksum) throw new AudioChunkError("corrupt", "The audio failed its checksum.");
  return file;
}
