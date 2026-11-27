import type { Pcm } from "./pcm";
import { buildOggOpus, DEFAULT_PRE_SKIP, type OpusPacket } from "./ogg";

/**
 * Squeezing speech with the browser's own Opus encoder (WebCodecs `AudioEncoder`). Speech at 24 kbit/s is about 180 KB a
 * minute, against 2.9 MB a minute as 16-bit PCM, which is what lets a lesson of several minutes fit in a few Firestore chunks.
 * This is the browser half of the spike in MD-257: it runs only in a browser, so the pipeline takes it as a parameter and
 * its tests use a stand-in.
 */

export const OPUS_BITRATE = 24_000;
/** Opus takes input at these rates; the speech model's 24 kHz is one of them. */
const OPUS_RATES = [8000, 12000, 16000, 24000, 48000];

export class EncoderUnavailableError extends Error {
  constructor() {
    super("This browser cannot compress audio (no Opus encoder).");
    this.name = "EncoderUnavailableError";
  }
}

/** Turns speech into one Ogg Opus file. */
export type SpeechEncoder = (pcm: Pcm, onProgress?: (fraction: number) => void) => Promise<{ file: Uint8Array; bitrate: number }>;

interface Codecs {
  AudioEncoder: typeof AudioEncoder;
  AudioData: typeof AudioData;
}

const codecs = (): Codecs | null => {
  const g = globalThis as unknown as Partial<Codecs>;
  return g.AudioEncoder && g.AudioData ? { AudioEncoder: g.AudioEncoder, AudioData: g.AudioData } : null;
};

const config = (rate: number): AudioEncoderConfig => ({
  codec: "opus",
  sampleRate: rate,
  numberOfChannels: 1,
  bitrate: OPUS_BITRATE,
  opus: { application: "voip", signal: "voice", frameDuration: 20_000, complexity: 9 },
} as AudioEncoderConfig);

/** Whether this browser can make Opus audio at this rate. Checked before any speech is paid for. */
export async function canEncodeOpus(rate = 24_000): Promise<boolean> {
  const api = codecs();
  if (!api || !OPUS_RATES.includes(rate)) return false;
  try {
    return (await api.AudioEncoder.isConfigSupported(config(rate))).supported === true;
  } catch {
    return false;
  }
}

/** The pre-skip the encoder wrote into its OpusHead description, when it gave one. */
export function preSkipFrom(description: AllowSharedBufferSource | undefined): number {
  if (!description) return DEFAULT_PRE_SKIP;
  const bytes = ArrayBuffer.isView(description) ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength) : new Uint8Array(description);
  if (bytes.length < 12 || String.fromCharCode(...bytes.subarray(0, 8)) !== "OpusHead") return DEFAULT_PRE_SKIP;
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(10, true);
}

/** Encode 16-bit mono speech to Ogg Opus in the browser. Throws `EncoderUnavailableError` where there is no Opus encoder. */
export const encodeSpeech: SpeechEncoder = async (pcm, onProgress) => {
  const api = codecs();
  if (!api || !(await canEncodeOpus(pcm.rate))) throw new EncoderUnavailableError();
  const packets: OpusPacket[] = [];
  let preSkip = DEFAULT_PRE_SKIP;
  let failure: unknown = null;
  const encoder = new api.AudioEncoder({
    output: (chunk, metadata) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      if (packets.length === 0) preSkip = preSkipFrom(metadata?.decoderConfig?.description);
      // The chunk's duration is in microseconds; an Opus granule counts samples at 48 kHz.
      packets.push({ data, samples48k: Math.round(((chunk.duration ?? 20_000) * 48) / 1000) });
    },
    error: (error) => {
      failure = error;
    },
  });
  encoder.configure(config(pcm.rate));
  const block = pcm.rate; // one second at a time keeps memory flat and lets the progress move
  for (let from = 0; from < pcm.samples.length && !failure; from += block) {
    const part = pcm.samples.subarray(from, Math.min(from + block, pcm.samples.length));
    const data = new api.AudioData({
      format: "s16",
      sampleRate: pcm.rate,
      numberOfFrames: part.length,
      numberOfChannels: 1,
      timestamp: Math.round((from * 1_000_000) / pcm.rate),
      data: part as unknown as BufferSource,
    });
    encoder.encode(data);
    data.close();
    onProgress?.(Math.min(1, (from + part.length) / pcm.samples.length));
    // Let the encoder's queue drain so a long lesson does not pile up.
    // Wait for the encoder's own "dequeue" event, not a timer: a timer is held to about one tick a second in a tab that is in the
    // background, which made a four-minute lesson take longer than anyone would wait. (A short timeout is the safety net.)
    while (encoder.encodeQueueSize > 8 && !failure) {
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          encoder.removeEventListener("dequeue", done);
          resolve();
        };
        const timer = setTimeout(done, 50);
        encoder.addEventListener("dequeue", done);
      });
    }
  }
  await encoder.flush();
  encoder.close();
  if (failure) throw failure instanceof Error ? failure : new Error("The audio encoder failed.");
  if (packets.length === 0) throw new Error("The audio encoder made no audio.");
  // The last packet is padded to a whole frame; trim it so the file's length is the speech's length.
  const exact = Math.round((pcm.samples.length * 48_000) / pcm.rate);
  const total = packets.reduce((n, p) => n + p.samples48k, 0);
  const last = packets[packets.length - 1]!;
  if (total > exact && last.samples48k - (total - exact) > 0) last.samples48k -= total - exact;
  return { file: buildOggOpus(packets, { inputRate: pcm.rate, preSkip }), bitrate: OPUS_BITRATE };
};
