import { useLiveQuery } from "dexie-react-hooks";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Chip } from "@/components/ui/chip";
import { db } from "@/data/db";

/**
 * Jobs tray: a button with a live count and a sheet listing background work from the device database. P1 (packages/jobs)
 * writes the rows; this reads them, so the tray needs no change when the runtime lands.
 */
export function JobsTray() {
  const jobs = useLiveQuery(() => db.jobs.where("status").anyOf("running", "queued").toArray(), []) ?? [];
  const count = jobs.length;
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
        <SheetDescription className="text-ink-2">Background work shows here while Learning OS is open.</SheetDescription>
        {count === 0 ? (
          <div className="rounded-card border border-dashed border-line p-6 text-center text-ink-2">Nothing running right now.</div>
        ) : (
          <ul className="flex flex-col gap-4">
            {jobs.map((j) => (
              <li key={j.id} className="flex items-center justify-between gap-4 rounded-card border border-line p-4">
                <div>
                  <div className="text-body">{j.title}</div>
                  <div className="text-small text-ink-2">{Math.round(j.progress * 100)}%</div>
                </div>
                <Chip tone={j.route}>{j.route === "cloud" ? "Cloud" : "Device"}</Chip>
              </li>
            ))}
          </ul>
        )}
      </SheetContent>
    </Sheet>
  );
}
