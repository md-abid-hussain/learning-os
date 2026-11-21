import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import type { AudioLine } from "@learning-os/schema";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { lineAt } from "@/audio/speech";
import { cn } from "@/lib/utils";

/** Speeds the speed button cycles through. */
export const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;

/** "8:40" / "1:02:03". */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** "3 minutes 12 seconds", for the scrubber's spoken value and the "available offline" line. */
export function spoken(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (m === 0) return part(s, "second");
  return s === 0 ? part(m, "minute") : `${part(m, "minute")} ${part(s, "second")}`;
}

export interface AudioPlayerProps {
  /** The Ogg Opus audio of the lesson. */
  file: Uint8Array;
  title: string;
  lines: readonly AudioLine[];
  durationMs: number;
  className?: string;
}

/**
 * Plays one lesson (S6.1): play and pause, a scrubber, back 15 seconds, speed, and a transcript whose current line follows the
 * audio and can be pressed to jump there. Nothing starts by itself. It plays from a local copy of the file, so it needs no
 * network, and it runs no AI.
 */
export function AudioPlayer({ file, title, lines, durationMs, className }: AudioPlayerProps) {
  const audio = useRef<HTMLAudioElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(0);
  const [length, setLength] = useState(durationMs);
  const [speed, setSpeed] = useState(1);
  const [showTranscript, setShowTranscript] = useState(true);

  // A blob URL for this file, released when the lesson changes or the screen closes.
  useEffect(() => {
    const next = URL.createObjectURL(new Blob([file as BlobPart], { type: "audio/ogg" }));
    setUrl(next);
    setPlaying(false);
    setFailed(false);
    setNow(0);
    setLength(durationMs);
    return () => URL.revokeObjectURL(next);
  }, [file, durationMs]);

  const current = useMemo(() => lineAt(lines, now), [lines, now]);
  const lineRefs = useRef<(HTMLLIElement | null)[]>([]);
  useEffect(() => {
    if (!playing) return;
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    lineRefs.current[current]?.scrollIntoView?.({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [current, playing]);

  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => setFailed(true));
    else el.pause();
  };
  const seek = (ms: number) => {
    const el = audio.current;
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(ms, length)) / 1000;
    setNow(el.currentTime * 1000);
  };
  const cycleSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed as (typeof SPEEDS)[number]) + 1) % SPEEDS.length]!;
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  };

  const speedName = `Speed ${speed} ${speed === 1 ? "time" : "times"}`;
  return (
    <div className={cn("space-y-4", className)}>
      {/* The element has no controls of its own: the buttons below are the controls. */}
      <audio
        ref={audio}
        src={url ?? undefined}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onWaiting={() => setBuffering(true)}
        onCanPlay={() => setBuffering(false)}
        onPlaying={() => setBuffering(false)}
        onTimeUpdate={(e) => setNow(e.currentTarget.currentTime * 1000)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setLength(d * 1000);
          e.currentTarget.playbackRate = speed;
        }}
        onError={() => setFailed(true)}
      />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button type="button" size="icon-lg" aria-pressed={playing} aria-label={playing ? "Pause" : "Play"} onClick={toggle} disabled={failed || !url} className="rounded-full pointer-coarse:size-11">
          {buffering && playing ? <Spinner aria-hidden /> : playing ? <Pause aria-hidden /> : <Play aria-hidden />}
        </Button>
        <span className="font-mono text-caption tabular-nums text-muted-foreground" aria-hidden>
          {clock(now)}
        </span>
        <input
          type="range"
          aria-label={`Position in ${title}`}
          min={0}
          max={Math.max(1000, Math.round(length))}
          step={1000}
          value={Math.min(Math.round(now), Math.round(length))}
          onChange={(e) => seek(Number(e.target.value))}
          aria-valuetext={`${spoken(now)} of ${spoken(length)}`}
          disabled={failed}
          className="h-2 min-w-32 flex-1 cursor-pointer accent-[var(--primary)] pointer-coarse:h-11"
        />
        <span className="font-mono text-caption tabular-nums text-muted-foreground" aria-hidden>
          {clock(length)}
        </span>
        <Button type="button" variant="ghost" size="sm" aria-label="Back 15 seconds" onClick={() => seek(now - 15_000)} disabled={failed} className="pointer-coarse:h-11">
          <RotateCcw aria-hidden />
          15
        </Button>
        <Button type="button" variant="outline" size="sm" aria-label={speedName} onClick={cycleSpeed} className="min-w-14 tabular-nums pointer-coarse:h-11">
          {speed}×
        </Button>
      </div>
      {failed && (
        <p role="alert" className="text-body text-destructive">
          This lesson didn't load. Try again.
        </p>
      )}

      <section aria-labelledby="transcript-title" className="space-y-2 rounded-lg border bg-card p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="transcript-title" className="font-display text-title-s font-semibold">
            Transcript
          </h2>
          <Button type="button" variant="link" size="sm" aria-expanded={showTranscript} aria-controls="transcript-lines" onClick={() => setShowTranscript((v) => !v)} className="pointer-coarse:h-11">
            {showTranscript ? "Hide transcript" : "Show transcript"}
          </Button>
        </div>
        <ol id="transcript-lines" hidden={!showTranscript} className="max-h-96 space-y-1 overflow-y-auto">
          {lines.map((line, i) => (
            <li key={i} ref={(el) => void (lineRefs.current[i] = el)}>
              <button
                type="button"
                onClick={() => seek(line.startMs)}
                aria-current={i === current && (playing || now > 0) ? "true" : undefined}
                className={cn(
                  "w-full rounded-md border border-transparent px-3 py-2 text-left text-body outline-none transition-colors pointer-coarse:min-h-11",
                  "hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                  i === current && (playing || now > 0) && "border-primary bg-accent",
                )}
              >
                <span className="block text-caption font-medium text-muted-foreground">
                  {line.speaker} · {clock(line.startMs)}
                </span>
                {line.text}
              </button>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
