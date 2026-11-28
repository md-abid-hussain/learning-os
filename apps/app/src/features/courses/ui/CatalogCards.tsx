import { Search, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { browseCatalogCourses, catalogCoursePicture, catalogCourseRoute, searchCatalogCourses, type CatalogCourseListing, type CoursePicture } from "@/catalog";
import { cn } from "@/lib/utils";
import { kindLabel, LEVEL_LABELS } from "../lib/model";

/** "Coding, beginner, 38 topics", or with units "Coding, beginner, 5 units, 38 topics" (commas, never dots). */
export function catalogMeta(c: Pick<CatalogCourseListing, "kind" | "level" | "topicCount" | "unitCount">, withUnits = false): string {
  return [
    kindLabel(c.kind),
    LEVEL_LABELS[c.level].toLowerCase(),
    withUnits ? `${c.unitCount} ${c.unitCount === 1 ? "unit" : "units"}` : null,
    `${c.topicCount} ${c.topicCount === 1 ? "topic" : "topics"}`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** "Jane Doe, CC BY-SA 4.0": who made a picture and its licence. */
export const creditLine = (p: CoursePicture): string => [p.credit.author, p.credit.license].filter((x) => x && x.trim()).join(", ");

const PAGE = 6;

/**
 * Catalog courses other learners built (design-approved.md §5; Courses.dc.html and NewCourse.dc.html): a helper line, a search
 * box, then cards with title, meta, a "N of M units ready" bar, Preview and "Use and pick topics". On the Courses page
 * (`variant="page"`) the cards are wider, show the units and the course's free picture with its credit, and the list starts
 * at six with Show more. Before a search, the most ready courses come first.
 */
export function CatalogCards({ title, headingId, variant = "page" }: { title: string; headingId: string; variant?: "page" | "compact" }) {
  const navigate = useNavigate();
  const page = variant === "page";
  const [term, setTerm] = useState("");
  const [courses, setCourses] = useState<CatalogCourseListing[] | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [preview, setPreview] = useState<CatalogCourseListing | null>(null);

  useEffect(() => {
    let live = true;
    const t = setTimeout(
      () => {
        void (term.trim() ? searchCatalogCourses(term) : browseCatalogCourses(page ? 24 : PAGE))
          .then((found) => {
            if (!live) return;
            setCourses(found);
            setShown(PAGE);
          })
          .catch(() => live && setCourses([]));
      },
      term.trim() ? 300 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term, page]);

  const use = (c: CatalogCourseListing) => navigate(catalogCourseRoute(c.key));
  const visible = courses?.slice(0, shown) ?? [];

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
        <div className={cn("flex min-w-0 flex-col gap-0.5", page && "flex-[1_1_280px]")}>
          <h2 id={headingId} className="text-h3 font-semibold">
            {title}
          </h2>
          <span className="text-caption text-ink-2">Courses other learners built. Ready units open at once, at no build cost.</span>
        </div>
        <label className={cn("flex h-8 items-center gap-2 rounded-[8px] border border-line bg-surface px-2.5 focus-within:border-ink", page ? "min-w-[200px] flex-[0_1_280px]" : "min-w-[180px] flex-[0_1_260px]")}>
          <Search aria-hidden="true" className="size-3.5 shrink-0 text-ink-2" />
          <span className="sr-only">Search the catalog</span>
          <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search the catalog" className="h-full min-w-0 flex-1 bg-transparent text-small text-ink outline-none placeholder:text-ink-2" />
        </label>
      </div>
      {courses === null ? (
        <div className="min-h-[148px]" aria-busy="true" />
      ) : courses.length === 0 ? (
        <p className="rounded-[12px] border border-line px-4 py-3 text-small text-ink-2">{term.trim() ? "No course in the catalog matches that." : "No courses in the catalog yet."}</p>
      ) : (
        <>
          <ul aria-label="Catalog courses" className={cn("grid gap-2.5", page ? "[grid-template-columns:repeat(auto-fill,minmax(min(280px,100%),1fr))]" : "[grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]")}>
            {visible.map((c) => (page ? <PageCard key={c.key} course={c} onPreview={setPreview} onUse={use} /> : <CompactCard key={c.key} course={c} onPreview={setPreview} onUse={use} />))}
          </ul>
          {courses.length > shown && (
            <div>
              <Button variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>
                Show more
              </Button>
            </div>
          )}
        </>
      )}
      <PreviewDialog course={preview} onClose={() => setPreview(null)} onUse={use} />
    </section>
  );
}

function ReadyBar({ c }: { c: CatalogCourseListing }) {
  const pct = Math.round((c.readyUnits / c.unitCount) * 100);
  return (
    <span className="flex items-center gap-2">
      <span className="block h-1 flex-1 rounded-[2px] bg-surface-2" aria-hidden="true">
        <span className="block h-1 rounded-[2px] bg-success" style={{ width: `${pct}%` }} />
      </span>
      <span className="shrink-0 whitespace-nowrap text-caption text-ink-2">
        {c.readyUnits} of {c.unitCount} {c.unitCount === 1 ? "unit" : "units"} ready
      </span>
    </span>
  );
}

function Actions({ c, onPreview, onUse }: { c: CatalogCourseListing; onPreview: (c: CatalogCourseListing) => void; onUse: (c: CatalogCourseListing) => void }) {
  return (
    <span className="mt-auto flex flex-wrap gap-1.5">
      <Button size="sm" variant="outline" onClick={() => onPreview(c)} aria-label={`Preview ${c.title}`}>
        Preview
      </Button>
      <Button size="sm" onClick={() => onUse(c)} aria-label={`Use ${c.title} and pick topics`}>
        Use and pick topics
      </Button>
    </span>
  );
}

/** Courses page card (Courses.dc.html): the course's free picture, when it has one, with its credit. */
function PageCard({ course: c, onPreview, onUse }: { course: CatalogCourseListing; onPreview: (c: CatalogCourseListing) => void; onUse: (c: CatalogCourseListing) => void }) {
  const [picture, setPicture] = useState<CoursePicture | null>(null);
  useEffect(() => {
    let live = true;
    void catalogCoursePicture(c)
      .then((p) => live && setPicture(p))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [c]);
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-[12px] border border-line p-3.5">
      <div className="flex min-w-0 items-start gap-3">
        {picture && (
          <span className="size-14 shrink-0 overflow-hidden rounded-[8px] border border-line bg-surface-2">
            <img src={picture.url} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setPicture(null)} />
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-body font-medium">{c.title}</span>
          <span className="text-caption text-ink-2">{catalogMeta(c, true)}</span>
          {picture && (
            <a href={picture.credit.licenseUrl || picture.credit.source} target="_blank" rel="noreferrer noopener" className="mt-0.5 truncate text-caption text-ink-2 hover:text-ink">
              {creditLine(picture)}
            </a>
          )}
        </span>
      </div>
      <ReadyBar c={c} />
      <Actions c={c} onPreview={onPreview} onUse={onUse} />
    </li>
  );
}

/** New course card (NewCourse.dc.html). */
function CompactCard({ course: c, onPreview, onUse }: { course: CatalogCourseListing; onPreview: (c: CatalogCourseListing) => void; onUse: (c: CatalogCourseListing) => void }) {
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-[12px] border border-line px-3.5 pb-3 pt-3.5">
      <span className="text-body font-medium">{c.title}</span>
      <span className="text-caption text-ink-2">{catalogMeta(c)}</span>
      <span className="mt-0.5">
        <ReadyBar c={c} />
      </span>
      <span className="mt-0.5">
        <Actions c={c} onPreview={onPreview} onUse={onUse} />
      </span>
    </li>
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
                    {catalogMeta(course, true)}, {course.readyUnits} of {course.unitCount} ready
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
