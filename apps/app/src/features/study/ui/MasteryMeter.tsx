import { LEVEL_NAMES, type MasteryLevel } from "@learning-os/learner-model";
import { cn } from "@/lib/utils";

/** Four bars that fill with the level, named in words for a screen reader (colour is never the only carrier). */
export function MasteryMeter({ level, started = false, showName = true, className }: { level: MasteryLevel; /** Something has been studied here, though no level is reached yet: "Just started", not "Not started". */ started?: boolean; showName?: boolean; className?: string }) {
  const name = level === 0 && started ? "Just started" : LEVEL_NAMES[level];
  return (
    <span role="img" aria-label={`Mastery: ${name}`} className={cn("inline-flex items-center gap-2", className)}>
      <span aria-hidden="true" className="flex gap-1">
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={cn("h-2 w-5 rounded-full", i <= level ? "bg-ink" : "bg-surface-2")} />
        ))}
      </span>
      {showName && <span aria-hidden="true" className="text-small text-ink-2">{name}</span>}
    </span>
  );
}
