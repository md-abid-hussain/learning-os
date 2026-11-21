import { useCallback, useEffect, useRef, useState } from "react";
import { Info, Mic, MicOff, Square } from "lucide-react";
import { KernelError, type Trace } from "@learning-os/kernel";
import { getKernel } from "@/ai/runtime";
import { usePlannedRun } from "@/ai/usePlannedRun";
import { RunBadge } from "@/components/ai/RunBadge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { announce } from "@/lib/live";
import { cn } from "@/lib/utils";
import { dictate, finishTranscript, plainText, transcribeTask, type DictationOutcome } from "@/study/dictation";
import { dictationInbox } from "@/study/dictationInbox";
import { cancelQueued } from "@/ai/runtime";
import { recordingSupported, startRecording, type ActiveRecording } from "@/study/recorder";
import { insertDictated } from "@/study/dictation";

/**
 * The microphone for a text field (S5.2). Pressing it records; stopping sends the audio through the Kernel to cloud
 * transcription, then tidies the words on the device with the pack's vocabulary and puts them into the field after what is
 * already there. Both steps show where they ran. Offline the recording waits in the Kernel's queue on this device and is
 * transcribed when the connection returns. Typing always works, and nothing is submitted by voice.
 */

export interface DictationMicProps {
  /** Where this field's waiting recording is remembered (one per field), so it survives a reload. */
  fieldKey: string;
  vocabulary: readonly string[];
  language: string;
  /** Change the field's text from what it is now. Used to add the words and to undo the tidy-up. */
  apply(update: (current: string) => string): void;
  /** The finished words, for a screen that needs to know how the answer was given. */
  onDictated?(info: { text: string; cleanedOnDevice: boolean }): void;
  disabled?: boolean;
  /** The status line's id, for the field's aria-describedby. */
  statusId?: string;
  className?: string;
}

type Phase =
  | { name: "idle" }
  | { name: "listening" }
  | { name: "transcribing" }
  | { name: "cleaning"; raw: string }
  | { name: "done"; raw: string; text: string; cleaned: boolean; transcribe: Trace; clean: Trace | null; undone: boolean }
  | { name: "waiting"; durationMs: number }
  | { name: "empty" }
  | { name: "failed"; message: string }
  | { name: "denied" };

export const COPY = {
  idle: "Press the mic to speak. Your words are added to what you've typed.",
  listening: "Listening… Press the mic to stop.",
  transcribing: "Turning your speech into text…",
  cleaning: "Tidying this up on your device… Subject words come from this pack.",
  doneDevice: "Transcribed in the cloud, tidied up on this device.",
  doneCloud: "Transcribed and tidied up in the cloud.",
  doneRaw: "Transcribed in the cloud. Tidying up wasn't possible, so these are your words as spoken.",
  offline: "Dictation needs a connection to turn speech into text. Type for now, or record and we'll transcribe it when you're back online.",
  waiting: "Saved. It will be transcribed when you're back online.",
  unavailable: "Dictation needs the cloud, and it isn't available in this workspace right now. Type your answer instead.",
  denied: "The microphone is off for this site. Type instead, or allow the microphone in your browser settings.",
  empty: "We didn't hear any words. Try again, or type instead.",
  unsupported: "This browser can't record from the microphone. Type your answer instead.",
} as const;

const clock = (ms: number) => {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

export function DictationMic({ fieldKey, vocabulary, language, apply, onDictated, disabled = false, statusId, className }: DictationMicProps) {
  const planned = usePlannedRun(transcribeTask({ mimeType: "audio/webm", base64: "" }));
  const offline = planned === "queued";
  const blocked = planned === "blocked";
  const supported = recordingSupported();
  const [phase, setPhase] = useState<Phase>(() => {
    const pending = dictationInbox.pending(fieldKey);
    return pending ? { name: "waiting", durationMs: pending.durationMs } : { name: "idle" };
  });
  const [level, setLevel] = useState(0);
  const recording = useRef<ActiveRecording | null>(null);
  const live = useRef(true);
  const options = useRef({ vocabulary, language });
  options.current = { vocabulary, language };
  const sink = useRef({ apply, onDictated });
  sink.current = { apply, onDictated };

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      recording.current?.cancel();
      recording.current = null;
    };
  }, []);

  // The level meter while listening.
  useEffect(() => {
    if (phase.name !== "listening") return;
    const timer = setInterval(() => setLevel(recording.current?.level() ?? 0), 120);
    return () => clearInterval(timer);
  }, [phase.name]);

  const finish = useCallback((outcome: DictationOutcome) => {
    if (!live.current) return;
    if (outcome.status === "empty") {
      setPhase({ name: "empty" });
      announce(COPY.empty);
      return;
    }
    if (outcome.status === "queued") return;
    sink.current.apply((current) => insertDictated(current, outcome.text));
    const cleanedOnDevice = outcome.cleaned && outcome.cleanTrace?.target === "device";
    sink.current.onDictated?.({ text: outcome.text, cleanedOnDevice });
    setPhase({ name: "done", raw: outcome.raw, text: outcome.text, cleaned: outcome.cleaned, transcribe: outcome.transcribeTrace, clean: outcome.cleanTrace, undone: false });
    announce(outcome.cleaned ? (cleanedOnDevice ? COPY.doneDevice : COPY.doneCloud) : COPY.doneRaw);
  }, []);

  const fail = useCallback((error: unknown) => {
    if (!live.current) return;
    if (error instanceof KernelError && (error.code === "CLOUD_LIMIT_REACHED" || error.code === "NEEDS_CLOUD_BUT_DEVICE_ONLY")) setPhase({ name: "failed", message: COPY.unavailable });
    else setPhase({ name: "failed", message: "That didn't work. Try again, or type your answer instead." });
  }, []);

  // A recording that waited in the queue: its words arrive here when the connection is back (or were kept while away).
  useEffect(() => {
    let taking = false;
    const take = async (key: string) => {
      if (key !== fieldKey || taking) return;
      const pending = dictationInbox.pending(fieldKey);
      const kernel = getKernel();
      if (!pending?.transcript || !pending.trace || !kernel) return;
      taking = true;
      setPhase({ name: "cleaning", raw: pending.transcript });
      const outcome = await finishTranscript(kernel, plainText(pending.transcript), pending.trace, options.current);
      // Forgotten only once the words are in the field: leaving mid-tidy keeps them for the next time it opens.
      if (!live.current) return;
      dictationInbox.forget(fieldKey);
      finish(outcome);
    };
    void take(fieldKey);
    return dictationInbox.subscribe((key) => void take(key));
  }, [fieldKey, finish]);

  const begin = async () => {
    try {
      recording.current = await startRecording(() => void stop());
      setPhase({ name: "listening" });
      announce("Listening.");
    } catch (error) {
      const failure = (error as { failure?: string }).failure;
      setPhase(failure === "unsupported" ? { name: "failed", message: COPY.unsupported } : { name: "denied" });
    }
  };

  const stop = async () => {
    const active = recording.current;
    recording.current = null;
    if (!active) return;
    const audio = await active.stop();
    if (!live.current) return;
    const kernel = getKernel();
    if (!audio || !kernel) {
      setPhase({ name: "empty" });
      return;
    }
    setPhase({ name: "transcribing" });
    announce(COPY.transcribing);
    try {
      const outcome = await dictate(kernel, audio, options.current);
      if (outcome.status === "queued") {
        dictationInbox.remember(fieldKey, outcome.jobId, audio.durationMs);
        if (live.current) setPhase({ name: "waiting", durationMs: audio.durationMs });
        announce(COPY.waiting);
        return;
      }
      finish(outcome);
    } catch (error) {
      fail(error);
    }
  };

  const deleteRecording = async () => {
    const pending = dictationInbox.pending(fieldKey);
    dictationInbox.forget(fieldKey);
    if (pending) await cancelQueued(pending.jobId);
    setPhase({ name: "idle" });
    announce("Recording deleted.");
  };

  const undo = (to: "raw" | "clean") => {
    if (phase.name !== "done") return;
    const { raw, text } = phase;
    const [from, into] = to === "raw" ? [text, raw] : [raw, text];
    sink.current.apply((current) => (current.includes(from) ? current.replace(from, () => into) : current));
    setPhase({ ...phase, undone: to === "raw" });
    announce(to === "raw" ? "Raw words restored." : "Clean-up restored.");
  };

  const listening = phase.name === "listening";
  const busy = phase.name === "transcribing" || phase.name === "cleaning";
  const unavailable = blocked || phase.name === "denied" || !supported;
  const name = unavailable ? "Dictation unavailable" : listening ? "Stop dictating" : offline ? "Record for later" : "Dictate";

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={listening ? "default" : "outline"}
          aria-pressed={listening}
          aria-label={name}
          disabled={disabled || unavailable || busy || phase.name === "waiting"}
          onClick={() => void (listening ? stop() : begin())}
          className={cn("pointer-coarse:h-11 pointer-coarse:min-w-11", listening && "outline outline-2 outline-offset-2 outline-ring")}
        >
          {unavailable ? <MicOff aria-hidden /> : listening ? <Square aria-hidden /> : <Mic aria-hidden />}
          <span className="max-[479px]:sr-only">{name}</span>
        </Button>
        {listening && (
          <span aria-hidden className="inline-block h-2 w-24 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full bg-primary motion-safe:transition-[width]" style={{ width: `${Math.round(8 + level * 92)}%` }} />
          </span>
        )}
      </div>

      {phase.name === "waiting" && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border bg-card p-3 text-body">
          <span className="font-medium">Recording, {clock(phase.durationMs)}</span>
          <RunBadge target="queued" />
          <Button type="button" size="sm" variant="ghost" onClick={() => void deleteRecording()} className="pointer-coarse:h-11">
            Delete recording
          </Button>
        </div>
      )}

      <p id={statusId} role="status" aria-live="polite" className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
        {busy && <Spinner aria-hidden className="size-3.5" />}
        <Status phase={phase} offline={offline} blocked={blocked} supported={supported} undo={undo} />
      </p>
    </div>
  );
}

function Status({ phase, offline, blocked, supported, undo }: { phase: Phase; offline: boolean; blocked: boolean; supported: boolean; undo(to: "raw" | "clean"): void }) {
  if (!supported) return <>{COPY.unsupported}</>;
  if (phase.name === "denied")
    return (
      <>
        <Info aria-hidden className="size-3.5" />
        {COPY.denied}
      </>
    );
  if (blocked) return <>{COPY.unavailable}</>;
  switch (phase.name) {
    case "listening":
      return <>{COPY.listening}</>;
    case "transcribing":
      return <>{COPY.transcribing}</>;
    case "cleaning":
      return (
        <>
          <RunBadge target="cloud" />
          {COPY.cleaning}
        </>
      );
    case "done": {
      const device = phase.cleaned && phase.clean?.target === "device";
      return (
        <>
          <RunBadge target="cloud" trace={phase.transcribe} />
          {device && <RunBadge target="device" trace={phase.clean} />}
          {phase.cleaned && !device && phase.clean && <RunBadge target="cloud" trace={phase.clean} />}
          <span>{phase.undone ? "Raw words restored." : phase.cleaned ? (device ? COPY.doneDevice : COPY.doneCloud) : COPY.doneRaw}</span>
          {phase.cleaned && (
            <Button type="button" variant="link" size="sm" className="h-auto p-0 text-caption" onClick={() => undo(phase.undone ? "clean" : "raw")}>
              {phase.undone ? "Redo clean-up" : "Undo clean-up"}
            </Button>
          )}
        </>
      );
    }
    case "waiting":
      return <>{COPY.waiting}</>;
    case "empty":
      return <>{COPY.empty}</>;
    case "failed":
      return <>{phase.message}</>;
    default:
      return <>{offline ? COPY.offline : COPY.idle}</>;
  }
}
