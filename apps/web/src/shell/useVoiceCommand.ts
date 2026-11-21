import { useCallback, useEffect, useRef, useState } from "react";
import { KernelError } from "@learning-os/kernel";
import { getKernel } from "@/ai/runtime";
import { usePlannedRun } from "@/ai/usePlannedRun";
import { announce } from "@/lib/live";
import { plainText, transcribeTask } from "@/study/dictation";
import { recordingSupported, startRecording, type ActiveRecording } from "@/study/recorder";

/**
 * Speaking to the command palette (S5.3). The recording goes through the same Kernel `transcribe` task as dictation (cloud
 * speech-to-text through Firebase AI Logic), but a command is not worth waiting for: offline it is not queued, the learner
 * is told to type instead. The words land in the palette's input and are understood like typed ones; nothing runs by voice.
 */

export type VoicePhase = "idle" | "listening" | "transcribing" | "denied" | "failed";

export const VOICE_COPY = {
  listening: "Listening… release Ctrl+Space when you're done.",
  listeningTouch: "Listening… tap the mic to stop.",
  transcribing: "Turning your speech into text…",
  transcribed: "Your words were transcribed in the cloud.",
  offline: "Voice commands need a connection. Type your command instead.",
  unavailable: "Voice commands need the cloud, and it isn't available in this workspace right now. Type your command instead.",
  denied: "The microphone is off for this site. Type instead, or allow the microphone in your browser settings.",
  unsupported: "This browser can't record from the microphone. Type your command instead.",
  empty: "We didn't hear any words. Try again, or type instead.",
  failed: "That didn't work. Try again, or type your command instead.",
} as const;

export interface VoiceCommand {
  phase: VoicePhase;
  /** What the status line says, or null when there is nothing to say. */
  message: string | null;
  /** The last transcript came from speech (shows the "transcribed in the cloud" note until the learner types). */
  heard: boolean;
  level: number;
  /** The mic can't be used at all right now (offline, blocked, no recorder, permission off). */
  disabled: boolean;
  start(): Promise<void>;
  /** Stop and transcribe. */
  stop(): Promise<void>;
  /** Forget the "heard" note (the learner typed). */
  typed(): void;
}

export function useVoiceCommand(onText: (text: string) => void, enabled: boolean): VoiceCommand {
  const planned = usePlannedRun(transcribeTask({ mimeType: "audio/webm", base64: "" }, {}));
  const offline = planned === "queued";
  const blocked = planned === "blocked";
  const supported = recordingSupported();
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [heard, setHeard] = useState(false);
  const [level, setLevel] = useState(0);
  const recording = useRef<ActiveRecording | null>(null);
  // Ctrl+Space released while the microphone is still being opened: stop as soon as it is open.
  const starting = useRef(false);
  const stopWhenOpen = useRef(false);
  const live = useRef(true);
  const sink = useRef(onText);
  sink.current = onText;

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      recording.current?.cancel();
      recording.current = null;
    };
  }, []);

  // Closing the palette while listening drops the recording.
  useEffect(() => {
    if (enabled) return;
    recording.current?.cancel();
    recording.current = null;
    setPhase("idle");
    setMessage(null);
    setHeard(false);
  }, [enabled]);

  useEffect(() => {
    if (phase !== "listening") return;
    const timer = setInterval(() => setLevel(recording.current?.level() ?? 0), 120);
    return () => clearInterval(timer);
  }, [phase]);

  const say = useCallback((next: string | null) => {
    setMessage(next);
    if (next) announce(next);
  }, []);

  const stop = useCallback(async () => {
    const active = recording.current;
    recording.current = null;
    if (!active) {
      if (starting.current) stopWhenOpen.current = true;
      return;
    }
    const audio = await active.stop();
    if (!live.current) return;
    const kernel = getKernel();
    if (!audio || !kernel) {
      setPhase("idle");
      say(VOICE_COPY.empty);
      return;
    }
    setPhase("transcribing");
    say(VOICE_COPY.transcribing);
    try {
      // Not queued: a command that arrives minutes later is no use.
      const result = await kernel.run({ ...transcribeTask(audio), queueIfOffline: false });
      if (!live.current) return;
      const text = result.status === "done" ? plainText(result.text) : "";
      setPhase("idle");
      if (!text) return say(VOICE_COPY.empty);
      setHeard(true);
      say(VOICE_COPY.transcribed);
      sink.current(text);
    } catch (error) {
      if (!live.current) return;
      setPhase("idle");
      if (error instanceof KernelError && (error.code === "CLOUD_LIMIT_REACHED" || error.code === "NEEDS_CLOUD_BUT_DEVICE_ONLY")) say(VOICE_COPY.unavailable);
      else say(navigator.onLine === false ? VOICE_COPY.offline : VOICE_COPY.failed);
    }
  }, [say]);

  const start = useCallback(async () => {
    if (recording.current) return;
    if (offline) return say(VOICE_COPY.offline);
    if (blocked) return say(VOICE_COPY.unavailable);
    starting.current = true;
    stopWhenOpen.current = false;
    try {
      const active = await startRecording(() => void stop());
      starting.current = false;
      if (!live.current) return active.cancel();
      recording.current = active;
      setPhase("listening");
      setHeard(false);
      say("Listening.");
      if (stopWhenOpen.current) await stop();
    } catch (error) {
      starting.current = false;
      const failure = (error as { failure?: string }).failure;
      setPhase(failure === "unsupported" ? "failed" : "denied");
      say(failure === "unsupported" ? VOICE_COPY.unsupported : VOICE_COPY.denied);
    }
  }, [offline, blocked, say, stop]);

  const typed = useCallback(() => setHeard(false), []);

  return {
    phase,
    message,
    heard,
    level,
    disabled: !supported || phase === "denied" || blocked,
    start,
    stop,
    typed,
  };
}
