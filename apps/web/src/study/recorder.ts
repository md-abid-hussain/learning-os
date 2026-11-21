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

export async function startRecording(onLimit?: () => void): Promise<ActiveRecording> {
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

  return {
    stop: () => {
      if (recorder.state !== "inactive") recorder.stop();
      return done;
    },
    cancel: () => {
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
