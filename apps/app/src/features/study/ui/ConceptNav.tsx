import type { Pack } from "@learning-os/schema";
import { ChevronLeft, ChevronRight, List, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { learnPath } from "../lib/paths";

const square = "grid size-[30px] shrink-0 place-items-center rounded-[7px] border border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";

/**
 * ‹ "Concept 4 of 13" › (approved design §5 and mockup): the arrows step through the unit, and the middle opens every concept
 * in a drawer from the left, with the ones still being written listed after them.
 */
export function ConceptNav({ pack, base, conceptId }: { pack: Pack; base: string; conceptId: string }) {
  const [open, setOpen] = useState(false);
  const index = pack.concepts.findIndex((c) => c.id === conceptId);
  const previous = pack.concepts[index - 1];
  const next = pack.concepts[index + 1];
  const pending = pack.partial?.pending ?? [];
  return (
    <>
      {previous ? (
        <Link to={learnPath(base, previous.id)} aria-label="Previous concept" className={square}>
          <ChevronLeft aria-hidden="true" className="size-[15px]" strokeWidth={2} />
        </Link>
      ) : (
        <span aria-hidden="true" className={cn(square, "opacity-40")}>
          <ChevronLeft className="size-[15px]" strokeWidth={2} />
        </span>
      )}
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="inline-flex h-[30px] shrink-0 items-center gap-[7px] whitespace-nowrap rounded-[7px] border border-line bg-surface px-2.5 text-small font-medium text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        <List aria-hidden="true" className="size-[15px]" strokeWidth={1.75} />
        Concept {index + 1} of {pack.concepts.length + pending.length}
      </button>
      {next ? (
        <Link to={learnPath(base, next.id)} aria-label="Next concept" className={square}>
          <ChevronRight aria-hidden="true" className="size-[15px]" strokeWidth={2} />
        </Link>
      ) : (
        <span aria-hidden="true" className={cn(square, "opacity-40")}>
          <ChevronRight className="size-[15px]" strokeWidth={2} />
        </span>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" hideClose className="w-[min(320px,100vw)] gap-0 overflow-y-auto p-0">
          <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
            <div className="min-w-0">
              <SheetTitle className="text-h3 font-semibold">Concepts</SheetTitle>
              <SheetDescription className="truncate text-caption text-ink-2">{pack.title}</SheetDescription>
            </div>
            <SheetClose aria-label="Close" className="grid size-8 shrink-0 place-items-center rounded-[8px] text-ink-2 hover:bg-surface-2 hover:text-ink">
              <X aria-hidden="true" className="size-4" strokeWidth={1.75} />
            </SheetClose>
          </div>
          <ol className="divide-y divide-line">
            {pack.concepts.map((c, i) => (
              <li key={c.id}>
                <Link
                  to={learnPath(base, c.id)}
                  onClick={() => setOpen(false)}
                  aria-current={c.id === conceptId ? "page" : undefined}
                  className={cn("flex items-center gap-3 px-4 py-2.5 text-small hover:bg-surface-2", c.id === conceptId ? "bg-surface-2 font-medium text-ink" : "text-ink")}
                >
                  <span className="w-5 shrink-0 tabular-nums text-ink-2">{i + 1}</span>
                  <span className="min-w-0 truncate">{c.title}</span>
                </Link>
              </li>
            ))}
            {pending.map((c, i) => (
              <li key={`p-${i}`} className="flex items-center gap-3 px-4 py-2.5 text-small text-ink-2">
                <span className="w-5 shrink-0 tabular-nums">{pack.concepts.length + i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="shrink-0 text-caption">Being written</span>
              </li>
            ))}
          </ol>
        </SheetContent>
      </Sheet>
    </>
  );
}
