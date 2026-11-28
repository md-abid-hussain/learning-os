import { Search, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { browseCatalogCourses, catalogCourseRoute, searchCatalogCourses, type CatalogCourseListing } from "@/catalog";
import { cn } from "@/lib/utils";
import { kindLabel, LEVEL_LABELS } from "../lib/model";
import { btn } from "./parts";

/**
 * "From the catalog": courses other learners started, as cards (design-approved.md §5): title, kind, level, topics, a
 * "N of M units ready" bar, Preview and "Use and pick topics". With a search box when `search` is on.
 */
export function CatalogCards({ search = true, max = 12 }: { search?: boolean; max?: number }) {
  const navigate = useNavigate();
  const [term, setTerm] = useState("");
  const [courses, setCourses] = useState<CatalogCourseListing[] | null>(null);
  const [preview, setPreview] = useState<CatalogCourseListing | null>(null);

  useEffect(() => {
    let live = true;
    const t = setTimeout(
      () => {
        void (term.trim() ? searchCatalogCourses(term) : browseCatalogCourses(max))
          .then((found) => live && setCourses(found.slice(0, max)))
          .catch(() => live && setCourses([]));
      },
      term.trim() ? 300 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term, max]);

  const use = (c: CatalogCourseListing) => navigate(catalogCourseRoute(c.key));

  return (
    <div className="flex flex-col gap-3">
      {search && (
        <label className="relative block max-w-[360px]">
          <span className="sr-only">Search the catalog</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-2" />
          <input
            type="search"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search courses"
            className="h-8 w-full rounded-[8px] border border-line bg-surface pl-8 pr-3 text-body text-ink placeholder:text-ink-2 focus:border-ink focus:outline-none"
          />
        </label>
      )}
      {courses === null ? (
        <div className="min-h-[136px]" aria-busy="true" />
      ) : courses.length === 0 ? (
        <p className="rounded-[12px] border border-line px-4 py-3 text-small text-ink-2">{term.trim() ? "No course in the catalog matches that." : "No courses in the catalog yet."}</p>
      ) : (
        <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">
          {courses.map((c) => (
            <li key={c.key} className="flex min-w-0 flex-col gap-3 rounded-[12px] border border-line bg-surface p-4">
              <div className="min-w-0">
                <h3 className="line-clamp-2 text-body font-medium">{c.title}</h3>
                <p className="mt-1 flex flex-wrap gap-x-3 text-caption text-ink-2">
                  {kindLabel(c.kind) ? <span>{kindLabel(c.kind)}</span> : null}
                  <span>{LEVEL_LABELS[c.level]}</span>
                  <span>
                    {c.topicCount} {c.topicCount === 1 ? "topic" : "topics"}
                  </span>
                </p>
              </div>
              <div className="mt-auto flex flex-col gap-1.5">
                <div className="h-1 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                  <div className="h-full rounded-full bg-success" style={{ width: `${Math.round((c.readyUnits / c.unitCount) * 100)}%` }} />
                </div>
                <span className="text-caption text-ink-2">
                  {c.readyUnits} of {c.unitCount} {c.unitCount === 1 ? "unit" : "units"} ready
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={cn(btn.secondary, btn.small)} onClick={() => setPreview(c)} aria-label={`Preview ${c.title}`}>
                  Preview
                </button>
                <button type="button" className={cn(btn.primary, btn.small)} onClick={() => use(c)} aria-label={`Use ${c.title} and pick topics`}>
                  Use and pick topics
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <PreviewDialog course={preview} onClose={() => setPreview(null)} onUse={use} />
    </div>
  );
}

/** The course's units and topics, before using it. */
function PreviewDialog({ course, onClose, onUse }: { course: CatalogCourseListing | null; onClose: () => void; onUse: (c: CatalogCourseListing) => void }) {
  return (
    <Dialog.Root open={course !== null} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/20 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-[120ms]" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[min(640px,calc(100dvh-48px))] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[12px] border border-line bg-surface shadow-[0_12px_32px_rgb(16_17_20/0.12),0_1px_3px_rgb(16_17_20/0.08)] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-[120ms]">
          {course && (
            <>
              <div className="flex items-start gap-3 border-b border-line px-5 py-4">
                <div className="min-w-0 flex-1">
                  <Dialog.Title className="text-h3 font-semibold">{course.title}</Dialog.Title>
                  <Dialog.Description className="mt-1 flex flex-wrap gap-x-3 text-caption text-ink-2">
                    {kindLabel(course.kind) ? <span>{kindLabel(course.kind)}</span> : null}
                    <span>{LEVEL_LABELS[course.level]}</span>
                    <span>
                      {course.readyUnits} of {course.unitCount} units ready
                    </span>
                  </Dialog.Description>
                </div>
                <Dialog.Close aria-label="Close" className={btn.icon}>
                  <X aria-hidden="true" className="size-4" />
                </Dialog.Close>
              </div>
              <ol className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
                {course.outline.units.map((u, i) => (
                  <li key={`${i}-${u.title}`} className="flex gap-3 px-5 py-3">
                    <span className="w-5 shrink-0 text-small tabular-nums text-ink-2">{i + 1}</span>
                    <div className="min-w-0">
                      <div className="text-body font-medium">{u.title}</div>
                      {u.topics.length > 0 && <div className="mt-0.5 text-caption text-ink-2">{u.topics.join(", ")}</div>}
                    </div>
                  </li>
                ))}
              </ol>
              <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
                <Dialog.Close className={btn.secondary}>Close</Dialog.Close>
                <button type="button" className={btn.primary} onClick={() => onUse(course)}>
                  Use and pick topics
                </button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
