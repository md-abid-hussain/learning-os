import { ChevronRight, Plus } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { useCourses } from "@/data/hooks";
import { courseSummary, type CourseStatusKind } from "@/features/home/courseSummary";
import { displayLocale } from "@/lib/locale";
import { withoutModelTier } from "@/lib/modelTier";
import { useTitle } from "@/lib/useTitle";
import { CatalogCards } from "./ui/CatalogCards";

const dateFmt = new Intl.DateTimeFormat(displayLocale(), { day: "numeric", month: "short" });
const tone: Record<CourseStatusKind, "cloud" | "warn" | "success" | "outline"> = { building: "cloud", stopped: "warn", ready: "success", idle: "outline" };

/** How much of a course is built (ready units out of all), as a small ring (the same one Home uses). */
function Ring({ fraction, kind }: { fraction: number; kind: CourseStatusKind }) {
  const c = 37.7;
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-[18px] shrink-0 -rotate-90">
      <circle cx="8" cy="8" r="6" fill="none" className="stroke-line" strokeWidth="2" />
      <circle cx="8" cy="8" r="6" fill="none" className={kind === "building" ? "stroke-cloud" : "stroke-ink"} strokeWidth="2" strokeLinecap="round" strokeDasharray={`${(fraction * c).toFixed(1)} ${c}`} />
    </svg>
  );
}

/**
 * Courses (design-approved.md §5): the learner's courses as rows (ring, title, meta, status, chevron), then "From the
 * catalog": courses other learners built, with how many units are ready.
 */
export function CoursesPage() {
  useTitle("Courses");
  const rows = useCourses();
  const courses = rows ? [...rows].sort((a, b) => b.updatedAt - a.updatedAt) : undefined;

  return (
    <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-7">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-h1 font-semibold">Courses</h1>
        <Button asChild>
          <Link to="/course/new">
            <Plus aria-hidden="true" />
            New course
          </Link>
        </Button>
      </header>

      <section aria-labelledby="mine-h" className="flex flex-col gap-2.5">
        <h2 id="mine-h" className="text-h3 font-semibold">
          Your courses
        </h2>
        {courses === undefined ? (
          <div className="min-h-14" aria-busy="true" />
        ) : courses.length === 0 ? (
          <p className="rounded-[12px] border border-line px-4 py-3 text-small text-ink-2">No courses yet. Start one with New course, or use one from the catalog.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
            {courses.map((c) => {
              const s = courseSummary(c, (at) => dateFmt.format(at));
              return (
                <li key={c.id}>
                  <Link to={`/course/${encodeURIComponent(c.id)}`} className="group flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-2 pl-4 pr-3.5 transition-colors hover:bg-surface-2/60">
                    <Ring fraction={s.fraction} kind={s.kind} />
                    <span className="flex min-w-0 flex-[1_1_200px] flex-col">
                      <span className="truncate text-body font-medium">{withoutModelTier(c.title)}</span>
                      <span className="truncate text-caption text-ink-2">{s.meta}</span>
                    </span>
                    <span className="ml-auto flex items-center gap-3">
                      <Chip tone={tone[s.kind]}>{s.status}</Chip>
                      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-2" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <CatalogCards title="From the catalog" headingId="courses-catalog-h" />
    </div>
  );
}

export { CoursesPage as Component };
