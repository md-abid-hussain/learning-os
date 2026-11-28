import { ArrowUp, Mic } from "lucide-react";

/**
 * A still picture of the real ask box: the first thing to try, with the mic beside send (docs/redesign/mockups/Welcome).
 * It is not an input; the visitor starts for real once they are inside. No typing animation (design-approved.md §6).
 */
export function HeroOmnibar() {
  return (
    <div aria-hidden="true" className="flex h-[52px] items-center gap-2 rounded-[10px] border border-line bg-surface pl-4 pr-2.5 text-left shadow-[0_1px_2px_rgb(16_17_20/0.05)] dark:shadow-none">
      <span className="min-w-0 flex-1 truncate text-[15px] leading-[22px] text-ink">Paste your syllabus</span>
      <span className="grid size-8 shrink-0 place-items-center rounded-[8px] border border-line text-ink-2">
        <Mic className="size-4" strokeWidth={1.75} />
      </span>
      <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-ink text-surface">
        <ArrowUp className="size-4" />
      </span>
    </div>
  );
}
