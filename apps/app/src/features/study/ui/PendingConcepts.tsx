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
      <ul aria-label={running ? "Being written" : "Not written yet"} className="flex flex-col divide-y divide-line rounded-card border border-dashed border-line">
        {pending.map((c, i) => (
          <li key={`${i}-${c.title}`} className="flex flex-wrap items-center gap-x-5 gap-y-2 p-4 text-ink-2">
            <span className="w-6 text-small tabular-nums" aria-hidden="true">
              {from + i}
            </span>
            <span className="min-w-0 flex-1 basis-56 text-body">{c.title}</span>
            <Chip tone={running ? "cloud" : "neutral"}>{running ? "Being written" : "Not written yet"}</Chip>
          </li>
        ))}
      </ul>
    </div>
  );
}
