import { Search, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { browseCatalogCourses, catalogCourseRoute, searchCatalogCourses, type CatalogCourseListing } from "@/catalog";
import { kindLabel, LEVEL_LABELS } from "../lib/model";

/** "Coding, beginner, 38 topics" (commas, never dots). */
export function catalogMeta(c: Pick<CatalogCourseListing, "kind" | "level" | "topicCount">): string {
  return [kindLabel(c.kind), LEVEL_LABELS[c.level].toLowerCase(), `${c.topicCount} ${c.topicCount === 1 ? "topic" : "topics"}`].filter(Boolean).join(", ");
}

/**
 * "Or start from the catalog" / "From the catalog" (design-approved.md §5): courses other learners built, as cards (title,
 * kind, level, topics, a "N of M units ready" bar, Preview and "Use and pick topics"), with a search box.
 */
export function CatalogCards({ title = "From the catalog", headingId, max = 12 }: { title?: string; headingId: string; max?: number }) {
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
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-col gap-0.5">
          <h2 id={headingId} className="text-h3 font-semibold">
            {title}
          </h2>
          <span className="text-caption text-ink-2">Courses other learners built. Ready units open at once, at no build cost.</span>
        </div>
        <label className="flex h-8 min-w-[180px] flex-[0_1_260px] items-center gap-2 rounded-[8px] border border-line px-2.5 focus-within:border-ink">
          <Search aria-hidden="true" className="size-3.5 shrink-0 text-ink-2" />
          <span className="sr-only">Search the catalog</span>
          <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search the catalog" className="min-w-0 flex-1 bg-transparent text-small text-ink outline-none placeholder:text-ink-2" />
        </label>
      </div>
      {courses === null ? (
        <div className="min-h-[132px]" aria-busy="true" />
      ) : courses.length === 0 ? (
        <p className="rounded-[12px] border border-line px-4 py-3 text-small text-ink-2">{term.trim() ? "No course in the catalog matches that." : "No courses in the catalog yet."}</p>
      ) : (
        <ul className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">
          {courses.map((c) => {
            const pct = Math.round((c.readyUnits / c.unitCount) * 100);
            return (
              <li key={c.key} className="flex min-w-0 flex-col gap-2 rounded-[12px] border border-line px-3.5 pb-3 pt-3.5">
                <span className="text-body font-medium">{c.title}</span>
                <span className="text-caption text-ink-2">{catalogMeta(c)}</span>
                <span className="mt-0.5 flex items-center gap-2">
                  <span className="block h-1 flex-1 rounded-[2px] bg-surface-2" aria-hidden="true">
                    <span className="block h-1 rounded-[2px] bg-success" style={{ width: `${pct}%` }} />
                  </span>
                  <span className="whitespace-nowrap text-caption text-ink-2">
                    {c.readyUnits} of {c.unitCount} {c.unitCount === 1 ? "unit" : "units"} ready
                  </span>
                </span>
                <span className="mt-0.5 flex flex-wrap gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => setPreview(c)} aria-label={`Preview ${c.title}`}>
                    Preview
                  </Button>
                  <Button size="sm" onClick={() => use(c)} aria-label={`Use ${c.title} and pick topics`}>
                    Use and pick topics
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <PreviewDialog course={preview} onClose={() => setPreview(null)} onUse={use} />
    </section>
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
              <div className="flex items-start gap-3 border-b border-line px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  <Dialog.Title className="text-h3 font-semibold">{course.title}</Dialog.Title>
                  <Dialog.Description className="mt-0.5 text-caption text-ink-2">
                    {catalogMeta(course)}, {course.readyUnits} of {course.unitCount} units ready
                  </Dialog.Description>
                </div>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon" aria-label="Close">
                    <X aria-hidden="true" />
                  </Button>
                </Dialog.Close>
              </div>
              <ol className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
                {course.outline.units.map((u, i) => (
                  <li key={`${i}-${u.title}`} className="flex gap-3 px-4 py-3">
                    <span className="w-5 shrink-0 text-small tabular-nums text-ink-2">{i + 1}</span>
                    <div className="min-w-0">
                      <div className="text-body font-medium">{u.title}</div>
                      {u.topics.length > 0 && <div className="mt-0.5 text-caption text-ink-2">{u.topics.join(", ")}</div>}
                    </div>
                  </li>
                ))}
              </ol>
              <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
                <Dialog.Close asChild>
                  <Button variant="outline">Close</Button>
                </Dialog.Close>
                <Button onClick={() => onUse(course)}>Use and pick topics</Button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
