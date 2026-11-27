import { MAX_RECORDING_MS, baseMime, type Recording } from "./dictation";

/**
 * Records the microphone with MediaRecorder. This is only the recording: the words come from the cloud transcription through
 * the Kernel (ADR-008), never from the browser's speech recognition. The audio stays in memory until it is sent or queued.
 */

export type StartFailure = "denied" | "no-microphone" | "unsupported";

export interface ActiveRecording {
  /** Stops and returns the recording. Resolves with null if nothing was captured. */
  stop(): Promise<Recording | null>;
  /** Stops and throws the audio away. */
  cancel(): void;
  /** Loudness 0 to 1, for the level meter. */
  level(): number;
}

export const recordingSupported = (): boolean => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(binary);
}

/** How long each live piece is. Short enough that words show soon after they are said, long enough to keep calls few. */
export const PIECE_MS = 4_000;

export interface LiveOptions {
  /** Called with each piece of a few seconds, in order, as soon as it is recorded (the last one when recording stops). */
  onPiece: (piece: { mimeType: `audio/${string}`; base64: string }) => void;
  pieceMs?: number;
}

/**
 * Pieces for live dictation: a second recorder on the same microphone, restarted every few seconds, so each piece is a whole
 * audio file the cloud can read on its own. The full recording (above) is kept as well, for the fallback.
 */
function startPieces(stream: MediaStream, live: LiveOptions) {
  let current: MediaRecorder | null = null;
  let stopped = false;
  /** Set by cancel: a piece still stopping is thrown away, not handed over. */
  let cancelled = false;
  let pending = Promise.resolve();
  const begin = () => {
    if (stopped) return;
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    const finished = new Promise<void>((resolve) => {
      recorder.onstop = async () => {
        if (chunks.length > 0 && !cancelled) {
          const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]!.type });
          // A piece under ~1 KB holds no speech worth a call.
          if (blob.size > 1_000) live.onPiece({ mimeType: baseMime(blob.type), base64: toBase64(await blob.arrayBuffer()) });
        }
        resolve();
      };
    });
    pending = pending.then(() => finished);
    recorder.start();
    current = recorder;
  };
  begin();
  const timer = setInterval(() => {
    const ending = current;
    begin();
    if (ending && ending.state !== "inactive") ending.stop();
  }, live.pieceMs ?? PIECE_MS);
  return {
    /** Stops cutting pieces; resolves once the last piece has been handed over. */
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      if (current && current.state !== "inactive") current.stop();
      await pending;
    },
    cancel: () => {
      stopped = true;
      cancelled = true;
      clearInterval(timer);
      if (current && current.state !== "inactive") current.stop();
    },
  };
}

export async function startRecording(onLimit?: () => void, live?: LiveOptions): Promise<ActiveRecording> {
  if (!recordingSupported()) throw Object.assign(new Error("Recording is not supported here"), { failure: "unsupported" satisfies StartFailure });
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    const name = (error as { name?: string }).name;
    const failure: StartFailure = name === "NotFoundError" || name === "OverconstrainedError" ? "no-microphone" : "denied";
    throw Object.assign(new Error("The microphone is not available"), { failure });
  }

  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  const startedAt = Date.now();
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };

  // A rough level for the meter. Where Web Audio is missing the meter just stays flat.
  let analyser: AnalyserNode | null = null;
  let context: AudioContext | null = null;
  try {
    context = new AudioContext();
    analyser = context.createAnalyser();
    analyser.fftSize = 256;
    context.createMediaStreamSource(stream).connect(analyser);
  } catch {
    analyser = null;
  }
  const samples = new Uint8Array(128);

  const release = () => {
    stream.getTracks().forEach((track) => track.stop());
    void context?.close().catch(() => undefined);
  };
  const limit = setTimeout(() => onLimit?.(), MAX_RECORDING_MS);

  const done = new Promise<Recording | null>((resolve) => {
    recorder.onstop = async () => {
      clearTimeout(limit);
      release();
      if (chunks.length === 0) return resolve(null);
      const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]!.type });
      resolve({ mimeType: baseMime(blob.type), base64: toBase64(await blob.arrayBuffer()), durationMs: Date.now() - startedAt });
    };
  });
  recorder.start();
  let pieces: ReturnType<typeof startPieces> | null = null;
  try {
    pieces = live ? startPieces(stream, live) : null;
  } catch {
    pieces = null; // a browser that cannot run two recorders still records the whole thing
  }

  return {
    stop: async () => {
      // The last piece is handed over before the microphone is released.
      await pieces?.stop();
      if (recorder.state !== "inactive") recorder.stop();
      return done;
    },
    cancel: () => {
      pieces?.cancel();
      clearTimeout(limit);
      chunks.length = 0;
      if (recorder.state !== "inactive") recorder.stop();
      else release();
    },
    level: () => {
      if (!analyser) return 0;
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const s of samples) peak = Math.max(peak, Math.abs(s - 128));
      return Math.min(1, peak / 64);
    },
  };
}
