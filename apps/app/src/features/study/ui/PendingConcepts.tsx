import { Link } from "react-router";
import { Chip } from "@/components/ui/chip";
import { useUnitStates } from "@/features/course/lib/useUnitStates";

/**
 * The concepts of a unit that are not written yet, under the ready ones (C16). While the build runs they are "Being
 * written"; when it has stopped they are "Not written yet", with the way to the course page to resume it.
 */
export function PendingConcepts({ courseId, packId, pending, from }: { courseId: string; packId: string; pending: readonly { title: string }[]; from: number }) {
  const entries = useUnitStates(courseId);
  const view = entries?.find((e) => e.packId === packId)?.view;
  const running = !view || view.phase === "building" || view.phase === "waiting";
  return (
    <div className="flex flex-col gap-2.5">
      {!running && (
        <p className="text-small text-ink-2">
          The build stopped before these were written.{" "}
          <Link to={`/course/${courseId}`} className="font-medium text-ink underline underline-offset-2">
            Resume it from the course
          </Link>
        </p>
      )}
      <ul aria-label={running ? "Being written" : "Not written yet"} className="overflow-hidden rounded-[12px] border border-line">
        {pending.map((c, i) => (
          <li key={`${i}-${c.title}`} className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1.5 py-2 pr-3.5 pl-4 [&+&]:border-t [&+&]:border-line">
            <span aria-hidden="true" className="w-[18px] shrink-0 text-small text-ink-2 tabular-nums">
              {from + i}
            </span>
            <span className="min-w-0 flex-[1_1_220px] truncate text-body text-ink-2">{c.title}</span>
            <Chip tone={running ? "cloud" : "neutral"} className="ml-auto">
              {running && (
                <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3 animate-spin motion-reduce:animate-none">
                  <circle cx="6" cy="6" r="4.5" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.5" />
                  <path d="M6 1.5a4.5 4.5 0 0 1 4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              )}
              {running ? "Being written" : "Not written yet"}
            </Chip>
          </li>
        ))}
      </ul>
    </div>
  );
}
