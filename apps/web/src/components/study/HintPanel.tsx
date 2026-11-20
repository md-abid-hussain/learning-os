import { useEffect, useRef } from "react";
import { Lock } from "lucide-react";
import { Markdown } from "@/components/Markdown";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

export interface HintPanelProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** The pack's hint ladder for this question, at most three. */
  ladder: readonly string[];
  /** How many rungs are shown. */
  revealed: number;
  /** Show the next rung. Writes a `hint_used` event. */
  onReveal(): void;
}

/**
 * The hint ladder: the pack's hints, one at a time, each a little closer to the answer without giving it. These are pack
 * text, not AI output, so they carry no run badge. Revealing a hint lowers what the question is worth toward mastery, and
 * the panel says so.
 */
export function HintPanel({ open, onOpenChange, ladder, revealed, onReveal }: HintPanelProps) {
  const newest = useRef<HTMLParagraphElement>(null);
  const firstLocked = useRef<HTMLButtonElement>(null);
  const seen = useRef(revealed);

  // Opening the panel puts focus on the first locked hint's button; revealing a hint moves focus to its text.
  useEffect(() => {
    if (revealed > seen.current) newest.current?.focus();
    seen.current = revealed;
  }, [revealed]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        onOpenAutoFocus={(event) => {
          if (firstLocked.current) {
            event.preventDefault();
            firstLocked.current.focus();
          }
        }}
      >
        <SheetHeader>
          <SheetTitle className="font-display text-title-s">Hints</SheetTitle>
          <SheetDescription>Hints come from your teacher's pack. Each one takes you one step closer without giving the answer.</SheetDescription>
        </SheetHeader>
        <ol className="flex-1 space-y-3 overflow-y-auto px-4">
          {ladder.length === 0 && <li className="text-body text-muted-foreground">This question has no hints.</li>}
          {ladder.map((hint, index) => {
            const shown = index < revealed;
            const next = index === revealed;
            return (
              <li key={index} className="rounded-lg border bg-card p-3">
                <p className="text-caption font-medium text-muted-foreground">Hint {index + 1}</p>
                {shown ? (
                  <p ref={index === revealed - 1 ? newest : undefined} tabIndex={-1} className="mt-1 outline-none">
                    <Markdown inline>{hint}</Markdown>
                  </p>
                ) : (
                  <div className="mt-1 flex items-center gap-2 text-muted-foreground">
                    <Lock aria-hidden className="size-4" />
                    {next ? (
                      <Button ref={firstLocked} size="sm" variant="secondary" onClick={onReveal} className="pointer-coarse:h-11">
                        Show hint {index + 1}
                      </Button>
                    ) : (
                      <span className="text-body">Locked</span>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <p className="p-4 text-caption text-muted-foreground">Using hints is fine. It just means this question counts a little less toward mastery.</p>
      </SheetContent>
    </Sheet>
  );
}
