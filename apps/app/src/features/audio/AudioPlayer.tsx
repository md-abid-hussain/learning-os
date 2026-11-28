import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AudioLine } from "@learning-os/schema";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { lineAt } from "./lib/speech";

export const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;

/** "8:40" / "1:02:03". */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** "3 minutes 12 seconds", for the scrubber's spoken value. */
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
  /** Start playing as soon as the file is ready (used when a chapter follows another). */
  autoPlay?: boolean;
  /** Called when the audio ends, so a list of chapters can move on. */
  onEnded?: () => void;
  className?: string;
}

/**
 * Plays one audio lesson from a local copy: play, scrubber, back 15 seconds, speed, and a transcript whose current line
 * follows the audio and can be pressed to jump. Runs no AI and needs no network. Shared by the overview and the Listen screen.
 */
export function AudioPlayer({ file, title, lines, durationMs, autoPlay, onEnded, className }: AudioPlayerProps) {
  const audio = useRef<HTMLAudioElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(0);
  const [length, setLength] = useState(durationMs);
  const [speed, setSpeed] = useState(1);
  const [showTranscript, setShowTranscript] = useState(false);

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
    if (!playing || !showTranscript) return;
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    lineRefs.current[current]?.scrollIntoView?.({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [current, playing, showTranscript]);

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

  return (
    <div className={cn("flex flex-col gap-2.5", className)}>
      <audio
        ref={audio}
        src={url ?? undefined}
        preload="auto"
        autoPlay={autoPlay}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          onEnded?.();
        }}
        onTimeUpdate={(e) => setNow(e.currentTarget.currentTime * 1000)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setLength(d * 1000);
          e.currentTarget.playbackRate = speed;
        }}
        onError={() => setFailed(true)}
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button type="button" size="icon" className="shrink-0" aria-label={playing ? "Pause" : "Play"} aria-pressed={playing} onClick={toggle} disabled={failed || !url}>
          {playing ? <Pause aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}
        </Button>
        <span className="shrink-0 text-caption tabular-nums text-ink-2" aria-hidden="true">{clock(now)}</span>
        <span className="relative flex h-5 min-w-[120px] flex-[1_1_160px] items-center">
          <span aria-hidden="true" className="relative block h-1 flex-1 rounded-[2px] bg-surface-2">
            <span className="block h-1 rounded-[2px] bg-ink" style={{ width: `${length > 0 ? Math.min(100, (now / length) * 100) : 0}%` }} />
            <span className="absolute -top-1 size-3 rounded-full border-2 border-surface bg-ink" style={{ left: `calc(${length > 0 ? Math.min(100, (now / length) * 100) : 0}% - 6px)` }} />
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
          className="absolute inset-0 m-0 h-full w-full cursor-pointer opacity-0"
        />
        </span>
        <span className="shrink-0 text-caption tabular-nums text-ink-2" aria-hidden="true">{clock(length)}</span>
        <span className="flex shrink-0 items-center gap-1">
          <Button type="button" variant="ghost" size="sm" aria-label="Back 15 seconds" onClick={() => seek(now - 15_000)} disabled={failed} className="gap-1 px-2 tabular-nums">
            <RotateCcw aria-hidden /> 15
          </Button>
          <Button type="button" variant="outline" size="sm" aria-label={`Speed ${speed} times`} onClick={cycleSpeed} className="min-w-11 px-2 tabular-nums">
            {speed}×
          </Button>
        </span>
      </div>
      {failed && (
        <p role="alert" className="text-small text-danger">
          This didn't load. Try again.
        </p>
      )}
      <button type="button" aria-expanded={showTranscript} aria-controls="transcript-lines" onClick={() => setShowTranscript((v) => !v)} className="self-start text-small text-ink-2 underline decoration-ink-2/50 underline-offset-2 hover:text-ink">
        {showTranscript ? "Hide transcript" : "Transcript"}
      </button>
      <ol id="transcript-lines" hidden={!showTranscript} className="flex max-h-80 flex-col gap-0.5 overflow-y-auto">
        {lines.map((line, i) => {
          const active = i === current && (playing || now > 0);
          return (
            <li key={i} ref={(el) => void (lineRefs.current[i] = el)}>
              <button
                type="button"
                onClick={() => seek(line.startMs)}
                aria-current={active ? "true" : undefined}
                className={cn("flex w-full flex-col gap-0.5 rounded-[8px] border border-transparent px-3 py-[7px] text-left text-small text-ink outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ink/40", active && "border-line bg-surface-2")}
              >
                <span className="text-caption text-ink-2">{line.speaker}, {clock(line.startMs)}</span>
                <span>{line.text}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
