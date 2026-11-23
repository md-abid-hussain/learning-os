import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/**
 * Jobs tray: a button with a count and a sheet. The list is empty until the jobs runtime (P1, packages/jobs) lands;
 * `count` will come from it. The sheet is the phone's tray too, so it opens from the bottom there.
 */
export function JobsTray({ count = 0 }: { count?: number }) {
  return (
    <Sheet>
      <SheetTrigger className="flex h-10 items-center gap-2.5 rounded-card border border-line bg-surface px-3.5 text-small transition-colors hover:bg-surface-2">
        Jobs
        {count > 0 && (
          <span className="rounded-full bg-cloud px-2 text-caption font-medium text-paper" aria-label={`${count} running`}>
            {count}
          </span>
        )}
      </SheetTrigger>
      <SheetContent>
        <SheetTitle className="font-serif text-h3">Jobs</SheetTitle>
        <SheetDescription className="text-ink-2">Background work shows here while Learning OS is open: building a course, indexing sources, transcribing.</SheetDescription>
        <div className="rounded-card border border-dashed border-line p-6 text-center text-ink-2">Nothing running right now.</div>
      </SheetContent>
    </Sheet>
  );
}
