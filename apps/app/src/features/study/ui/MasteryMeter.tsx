import { LEVEL_NAMES, type MasteryLevel } from "@learning-os/learner-model";
import { cn } from "@/lib/utils";

/**
 * Four bars that fill with the level, named in words for a screen reader (colour is never the only carrier). `sm` is the
 * approved row meter: 16 by 4 px bars and the level's name in a fixed 156 px slot, so a column of rows lines up.
 */
export function MasteryMeter({
  level,
  started = false,
  showName = true,
  size = "md",
  className,
}: {
  level: MasteryLevel;
  /** Something has been studied here, though no level is reached yet: "Just started", not "Not started". */
  started?: boolean;
  showName?: boolean;
  size?: "md" | "sm";
  className?: string;
}) {
  const name = level === 0 && started ? "Just started" : LEVEL_NAMES[level];
  const sm = size === "sm";
  return (
    <span role="img" aria-label={`Mastery: ${name}`} className={cn("inline-flex items-center gap-2", sm && "w-[156px] shrink-0", className)}>
      <span aria-hidden="true" className={cn("flex", sm ? "gap-[3px]" : "gap-1")}>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={cn(sm ? "h-1 w-4 rounded-[2px]" : "h-2 w-5 rounded-full", i <= level ? "bg-ink" : "bg-surface-2")} />
        ))}
      </span>
      {showName && <span aria-hidden="true" className={cn("whitespace-nowrap text-ink-2", sm ? "text-caption" : "text-small")}>{name}</span>}
    </span>
  );
}
