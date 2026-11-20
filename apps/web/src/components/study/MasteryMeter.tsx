import { LEVEL_NAMES, type MasteryLevel } from "@learning-os/learner-model";
import { cn } from "@/lib/utils";

const STEPS = [1, 2, 3, 4] as const;
const FILL = ["bg-mastery-0", "bg-mastery-1", "bg-mastery-2", "bg-mastery-3", "bg-mastery-4"] as const;

export interface MasteryMeterProps {
  level: MasteryLevel;
  /** A small bar with the level digit beside it, for lists. The full meter prints the level name instead. */
  compact?: boolean;
  /** A line under the full meter, for example "3 of 9 concepts secure". */
  note?: string;
  /** What the meter is of, put before the level in its accessible name ("Mastery of Afterload"). */
  of?: string;
  className?: string;
}

/**
 * The five-step mastery scale: four bars that fill as the level rises, and the level in words (or as a digit when
 * compact). The meter's name always says the level, so it never relies on the colour: "Mastery 3 of 4: Secure".
 */
export function MasteryMeter({ level, compact = false, note, of, className }: MasteryMeterProps) {
  const name = `${of ? `${of}: ` : ""}Mastery ${level} of 4: ${LEVEL_NAMES[level]}`;
  const bars = (
    <span aria-hidden className="inline-flex gap-1">
      {STEPS.map((step) => (
        <span
          key={step}
          className={cn(
            "h-2 rounded-full border border-border/60 forced-colors:border-[ButtonText]",
            compact ? "w-4" : "w-7",
            step <= level ? `${FILL[level]} border-transparent forced-colors:bg-[Highlight]` : "bg-muted-strong",
          )}
        />
      ))}
    </span>
  );

  if (compact) {
    return (
      <span role="img" aria-label={name} className={cn("inline-flex items-center gap-2 tabular-nums", className)}>
        {bars}
        <span aria-hidden className="text-caption font-medium text-muted-foreground">
          {level}
        </span>
      </span>
    );
  }
  return (
    <span className={cn("inline-flex flex-col gap-1", className)}>
      <span role="img" aria-label={name} className="inline-flex items-center gap-2">
        {bars}
        <span aria-hidden className="text-body font-medium">
          {LEVEL_NAMES[level]}
        </span>
      </span>
      {note && <span className="text-caption text-muted-foreground">{note}</span>}
    </span>
  );
}
