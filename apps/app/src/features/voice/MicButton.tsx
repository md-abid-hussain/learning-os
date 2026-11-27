import { KernelError } from "@learning-os/kernel";
import { Mic, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { announce } from "@/kernel/live";
import { trackedKernel } from "@/kernel/runtime";
import { createLiveTranscript, type LiveTranscript } from "@/kernel/liveTranscribe";
import { deviceOnlyNow } from "@/kernel/runtime";
import { dictate, insertDictated, tidyTranscript } from "./lib/dictation";
import { recordingSupported, startRecording, type ActiveRecording, type StartFailure } from "./lib/recorder";

type State = { phase: "idle" } | { phase: "recording" } | { phase: "working"; step: "transcribing" } | { phase: "note"; text: string };

const FAILURE: Record<StartFailure, string> = {
  denied: "Microphone access was blocked. Allow it in the browser's site settings.",
  "no-microphone": "No microphone was found.",
  unsupported: "Recording is not supported in this browser.",
};

/** A text box the mic writes into: live words while recording, the final words after. It never submits the box. */
export interface MicField {
  value: string;
  set: (text: string) => void;
}

/**
 * The mic (product-spec 3.6): tap to start, tap to stop. Speech is transcribed by the cloud through the Kernel (the browser's
 * own speech recognition is not used, ADR-008). With a `field`, words appear in the box while the learner speaks (pieces of a
 * few seconds, `live.transcribe`), and on stop the box keeps the text, tidied, to edit and send with Ask or Enter: the mic never
 * submits. If a live piece fails, the whole recording is transcribed on stop instead. Without a `field`, the final words go to
 * `onText`. The audio is never kept. Offline, the recording waits in the Kernel's queue on this device.
 */
export function MicButton({ onText, field, vocabulary = [], className, label = "Speak", autoStart = false, onStatus, language }: { onText?: (text: string) => void; field?: MicField; /** The language being spoken (a base code); English when absent. Another language is transcribed in the cloud. */ language?: string; vocabulary?: readonly string[]; className?: string; label?: string; autoStart?: boolean; /** Show the status text elsewhere: it is passed here instead of rendered next to the button. */ onStatus?: (text: string) => void }) {
  const [state, setState] = useState<State>({ phase: "idle" });
  const [level, setLevel] = useState(0);
  const active = useRef<ActiveRecording | null>(null);
  const live = useRef<{ transcript: LiveTranscript; base: string } | null>(null);
  const starting = useRef(false);
  const mounted = useRef(true);
  const aborter = useRef<AbortController | null>(null);
  const fieldRef = useRef(field);
  fieldRef.current = field;
  const supported = recordingSupported();

  /** The final words: into the field after what was there before recording, or to `onText`. */
  const deliver = useCallback(
    (text: string, base: string | null) => {
      const target = fieldRef.current;
      if (target && base !== null) target.set(insertDictated(base, text));
      else onText?.(text);
    },
    [onText],
  );

  const stopAndSend = useCallback(async () => {
    const rec = active.current;
    active.current = null;
    if (!rec) return;
    const running = live.current;
    live.current = null;
    const recording = await rec.stop();
    if (!recording) return setState({ phase: "note", text: "Nothing was recorded." });
    const kernel = trackedKernel();
    if (!kernel) return setState({ phase: "note", text: "AI is not set up in this build, so speech cannot be turned into text." });
    setState({ phase: "working", step: "transcribing" });
    try {
      if (running) {
        const heard = await running.transcript.finish();
        if (heard.complete && !heard.text) return setState({ phase: "note", text: "I did not hear any words. Try again, closer to the microphone." });
        if (heard.complete && heard.text) {
          const tidy = await tidyTranscript(kernel, { transcript: heard.text, vocabulary, language: language ?? "en" });
          setState({ phase: "idle" });
          announce("Heard you. Edit the text, then send it.");
          return deliver(tidy.text, running.base);
        }
      }
      const outcome = await dictate(kernel, recording, { vocabulary, language: language ?? "en" });
      if (outcome.status === "done") {
        setState({ phase: "idle" });
        announce(field ? "Heard you. Edit the text, then send it." : "Heard you.");
        deliver(outcome.text, running?.base ?? (fieldRef.current ? fieldRef.current.value : null));
      } else if (outcome.status === "queued") setState({ phase: "note", text: "You are offline. The recording is kept on this device and will be turned into text when you are back." });
      else setState({ phase: "note", text: "I did not hear any words. Try again, closer to the microphone." });
    } catch (e) {
      setState({ phase: "note", text: e instanceof KernelError && e.code === "CLOUD_LIMIT_REACHED" ? "Today's cloud allowance is used up, so speech cannot be turned into text." : "That did not work. Check Device and cloud in the top bar, then try again." });
    }
  }, [deliver, vocabulary, language, field]);

  const start = useCallback(async () => {
    // One recording at a time: a second tap while the microphone prompt is open must not start another one (it would keep
    // sending pieces to the cloud with nothing to stop it).
    if (starting.current || active.current) return;
    starting.current = true;
    const abort = new AbortController();
    try {
      const kernel = trackedKernel();
      const target = fieldRef.current;
      // Live words need the cloud now: online, and input allowed to leave the device. Otherwise it records and transcribes on stop.
      const canLive = Boolean(target && kernel && navigator.onLine && !deviceOnlyNow());
      const base = target?.value ?? "";
      const transcript = canLive ? createLiveTranscript(kernel!, (text) => !abort.signal.aborted && fieldRef.current?.set(insertDictated(base, text)), { signal: abort.signal }) : null;
      const rec = await startRecording(() => void stopAndSend(), transcript ? { onPiece: (piece) => !abort.signal.aborted && transcript.add(piece) } : undefined);
      if (!mounted.current) {
        // Left the page while the prompt was open: nothing is recorded or sent.
        abort.abort();
        rec.cancel();
        return;
      }
      active.current = rec;
      aborter.current = abort;
      live.current = transcript ? { transcript, base } : null;
      setState({ phase: "recording" });
      announce("Listening.");
    } catch (e) {
      setState({ phase: "note", text: FAILURE[(e as { failure?: StartFailure }).failure ?? "unsupported"] });
    } finally {
      starting.current = false;
    }
  }, [stopAndSend]);

  // A meter while recording: the loudness, a few times a second.
  useEffect(() => {
    if (state.phase !== "recording") return;
    const id = setInterval(() => setLevel(active.current?.level() ?? 0), 90);
    return () => clearInterval(id);
  }, [state.phase]);

  // Leaving the page throws a recording in progress away, and live pieces still out are dropped.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      aborter.current?.abort();
      active.current?.cancel();
      active.current = null;
    };
  }, []);

  useEffect(() => {
    if (autoStart && supported) void start();
    // Once, when opened from the phone bar's centre button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const recording = state.phase === "recording";
  const working = state.phase === "working";
  const statusText = recording ? (field ? "Listening… words appear as you speak" : "Listening… tap to stop") : working ? "Turning speech into text…" : state.phase === "note" ? state.text : "";
  useEffect(() => {
    onStatus?.(statusText);
  }, [onStatus, statusText]);
  if (!supported) return null;
  return (
    <span className="inline-flex items-center gap-2">
      {!onStatus && (
        <span aria-live="polite" className="max-w-[220px] text-right text-small text-ink-2">
          {statusText}
        </span>
      )}
      <button
        type="button"
        aria-label={recording ? "Stop recording" : working ? "Turning speech into text" : label}
        aria-pressed={recording}
        disabled={working}
        onClick={() => (recording ? void stopAndSend() : void start())}
        className={cn("relative grid size-11 shrink-0 place-items-center rounded-full border transition-colors disabled:opacity-60", recording ? "border-danger bg-danger text-paper" : "border-line bg-surface text-ink hover:bg-surface-2", className)}
      >
        {recording && <span aria-hidden="true" className="absolute inset-0 rounded-full border-2 border-danger" style={{ transform: `scale(${1 + level * 0.5})`, opacity: 0.35 + level * 0.5, transition: "transform 90ms, opacity 90ms" }} />}
        {recording ? <Square aria-hidden="true" className="size-4" /> : <Mic aria-hidden="true" className="size-5" />}
      </button>
    </span>
  );
}
