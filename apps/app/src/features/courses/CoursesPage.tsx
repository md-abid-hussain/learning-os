import { ChevronRight, Plus } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router";
import { useCourses } from "@/data/hooks";
import { useTitle } from "@/lib/useTitle";
import { courseSummary, sortCourses } from "./lib/model";
import { CatalogCards } from "./ui/CatalogCards";
import { btn, ProgressRing, SectionHeading, StatusPill } from "./ui/parts";

/**
 * Courses (design-approved.md §5): the learner's courses as rows (progress ring, title, meta, status, chevron), then "From
 * the catalog": courses other learners started, with how many units are ready.
 */
export function CoursesPage() {
  useTitle("Courses");
  const rows = useCourses();
  const courses = useMemo(() => (rows ? sortCourses(rows).map((r) => courseSummary(r)) : undefined), [rows]);

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-h1 font-semibold">Courses</h1>
        <Link to="/course/new" className={`${btn.primary} ml-auto`}>
          <Plus aria-hidden="true" className="size-4" />
          New course
        </Link>
      </header>

      <section aria-label="Your courses">
        {courses === undefined ? (
          <div className="min-h-[56px]" aria-busy="true" />
        ) : courses.length === 0 ? (
          <div className="rounded-[12px] border border-line px-4 py-3 text-small text-ink-2">No courses yet. Start one with New course, or use one from the catalog below.</div>
        ) : (
          <ul className="divide-y divide-line rounded-[12px] border border-line bg-surface">
            {courses.map((c) => (
              <li key={c.id}>
                <Link to={`/course/${c.id}`} className="flex min-h-[56px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-surface-2 focus-visible:bg-surface-2">
                  <ProgressRing value={c.progress} label={`${Math.round(c.progress * 100)}% of units ready`} />
                  <div className="min-w-0 flex-[1_1_220px]">
                    <div className="truncate text-body font-medium">{c.title}</div>
                    <div className="flex gap-x-3 truncate text-caption text-ink-2">
                      {c.meta.map((m) => (
                        <span key={m}>{m}</span>
                      ))}
                    </div>
                  </div>
                  <div className="ml-auto flex items-center gap-2">
                    <StatusPill pill={c.status} />
                    <ChevronRight aria-hidden="true" className="size-4 text-ink-2" />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="from-catalog">
        <SectionHeading id="from-catalog">From the catalog</SectionHeading>
        <CatalogCards />
      </section>
    </div>
  );
}

export { CoursesPage as Component };
