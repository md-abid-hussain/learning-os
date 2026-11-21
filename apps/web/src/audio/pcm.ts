/**
 * Speech as the speech model returns it, and the plain 16-bit PCM the encoder takes. A unary call answers with a WAV file
 * (24 kHz, mono, 16-bit); a streamed one with raw `audio/l16;rate=24000` bytes. Both are read here, so the app does not care
 * which one the SDK gives. Nothing here touches the network or the browser: it runs in tests as it is.
 */

export const SPEECH_RATE = 24_000;

export interface Pcm {
  samples: Int16Array;
  rate: number;
}

export class SpeechFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpeechFormatError";
  }
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const ascii = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));

/** The sample rate named in a MIME type such as `audio/l16;rate=24000`, if it names one. */
export function rateFromMime(mimeType: string): number | null {
  const match = /rate=(\d{4,6})/i.exec(mimeType);
  return match ? Number(match[1]) : null;
}

function int16From(bytes: Uint8Array): Int16Array {
  // Copy: a view into a base64 decode may not be 2-byte aligned.
  const even = bytes.byteLength - (bytes.byteLength % 2);
  const copy = new Uint8Array(even);
  copy.set(bytes.subarray(0, even));
  return new Int16Array(copy.buffer);
}

/** Read the PCM out of a 16-bit mono WAV file. A different layout is refused: the encoder is set up for exactly this. */
export function readWav(bytes: Uint8Array): Pcm {
  if (bytes.length < 44 || ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WAVE") throw new SpeechFormatError("Not a WAV file.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 12;
  let rate = 0;
  while (at + 8 <= bytes.length) {
    const id = ascii(bytes, at, 4);
    const size = view.getUint32(at + 4, true);
    if (id === "fmt ") {
      const format = view.getUint16(at + 8, true);
      const channels = view.getUint16(at + 10, true);
      rate = view.getUint32(at + 12, true);
      const bits = view.getUint16(at + 22, true);
      if (format !== 1 || channels !== 1 || bits !== 16) throw new SpeechFormatError("The speech is not 16-bit mono.");
    } else if (id === "data") {
      if (rate === 0) throw new SpeechFormatError("The WAV file has no format.");
      // A streamed file can carry a size of 0 or 0xFFFFFFFF: the data then runs to the end.
      const end = size === 0 || size === 0xffffffff || at + 8 + size > bytes.length ? bytes.length : at + 8 + size;
      return { samples: int16From(bytes.subarray(at + 8, end)), rate };
    }
    at += 8 + size + (size % 2);
  }
  throw new SpeechFormatError("The WAV file has no audio.");
}

/** The PCM of one reply from the speech model, whichever of the two formats it came in. */
export function decodeSpeech(audio: { mimeType: string; base64: string }): Pcm {
  const bytes = base64ToBytes(audio.base64);
  const mime = audio.mimeType.toLowerCase();
  if (mime.includes("wav") || (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF")) return readWav(bytes);
  if (mime.includes("l16") || mime.includes("pcm")) return { samples: int16From(bytes), rate: rateFromMime(mime) ?? SPEECH_RATE };
  throw new SpeechFormatError(`Unknown audio format: ${audio.mimeType}`);
}

/** Pieces of speech one after another with `gapMs` of silence between them, and where each piece starts. All must share a rate. */
export function joinPcm(pieces: Pcm[], gapMs: number): { pcm: Pcm; startsMs: number[]; durationMs: number } {
  if (pieces.length === 0) throw new SpeechFormatError("There is no speech to join.");
  const rate = pieces[0]!.rate;
  if (pieces.some((p) => p.rate !== rate)) throw new SpeechFormatError("The pieces of speech have different sample rates.");
  const gap = Math.round((gapMs * rate) / 1000);
  const total = pieces.reduce((sum, p) => sum + p.samples.length, 0) + gap * (pieces.length - 1);
  const samples = new Int16Array(total);
  const startsMs: number[] = [];
  let at = 0;
  for (const piece of pieces) {
    startsMs.push(Math.round((at * 1000) / rate));
    samples.set(piece.samples, at);
    at += piece.samples.length + gap;
  }
  return { pcm: { samples, rate }, startsMs, durationMs: Math.round((total * 1000) / rate) };
}

export const durationMsOf = (pcm: Pcm) => Math.round((pcm.samples.length * 1000) / pcm.rate);
