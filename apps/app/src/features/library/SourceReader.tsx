import type { Source } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronDown, ExternalLink, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Markdown } from "@/components/content/Markdown";
import { StoredSearchSuggestions } from "@/components/SearchSuggestions";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { db } from "@/data/db";
import { hostOf, isSearchRedirect } from "@/agent/refs";
import { cn } from "@/lib/utils";
import { deleteSource, rereadSource, sourceText } from "./lib/sources";

const KIND_LABEL: Record<Source["kind"], string> = { note: "Note", file: "File", url: "Web page", search: "Web search", capture: "Captured page", syllabus: "Syllabus" };
const PREVIEW_CHARS = 2500;

/**
 * One source, opened (plan 3.4 Library): what was stored from it, its digest and key terms, where it is used, and Re-read and
 * Delete. Seeing the stored text is what makes a thin import visible.
 */
export function SourceReader({ sourceId, onOpenChange }: { sourceId: string | null; onOpenChange: (open: boolean) => void }) {
  const source = useLiveQuery(async () => (sourceId ? ((await db.sources.get(sourceId)) ?? null) : null), [sourceId]);
  const text = useLiveQuery(async () => (sourceId ? sourceText(sourceId) : ""), [sourceId, source?.passageCount]);
  const usedIn = useLiveQuery(async () => {
    if (!source) return [];
    const courses = await db.courses.toArray();
    return courses.filter((c) => c.id === source.courseId || c.course?.createdFromSourceId === source.id).map((c) => ({ id: c.id, title: c.title }));
  }, [source?.id, source?.courseId]);
  const [all, setAll] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [rereading, setRereading] = useState(false);
  const open = sourceId !== null;
  const long = (text?.length ?? 0) > PREVIEW_CHARS;

  return (
    <Sheet open={open} onOpenChange={(o) => (o ? undefined : (setAll(false), onOpenChange(false)))}>
      <SheetContent className="flex flex-col gap-4 overflow-y-auto sm:max-w-[640px]">
        {source ? (
          <>
            <div className="flex flex-col gap-1.5 pr-8">
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone="outline">{KIND_LABEL[source.kind]}</Chip>
                {source.status === "ready" ? <Chip tone="device">{source.passageCount} passages</Chip> : <Chip tone="outline">{source.status === "failed" ? "Not read" : "Reading…"}</Chip>}
              </div>
              <SheetTitle className="text-h3">{source.title}</SheetTitle>
              <SheetDescription className="flex flex-wrap items-center gap-x-3 text-caption text-ink-2">
                <span>Added {new Date(source.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
                {source.url && (
                  <>
                    <a href={source.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-cloud hover:underline">
                      {isSearchRedirect(source.url) ? "Open page" : hostOf(source.url)}
                      <ExternalLink aria-hidden="true" className="size-3" />
                    </a>
                  </>
                )}
              </SheetDescription>
            </div>

            {source.digest && <p className="text-small text-ink-2">{source.digest}</p>}
            {source.keyTerms.length > 0 && (
              <ul className="flex flex-wrap gap-1.5" aria-label="Key terms">
                {source.keyTerms.map((t) => (
                  <li key={t} className="rounded-full bg-surface-2 px-2.5 py-0.5 text-caption">
                    {t}
                  </li>
                ))}
              </ul>
            )}
            {(usedIn?.length ?? 0) > 0 && (
              <p className="text-small text-ink-2">
                Used in{" "}
                {usedIn!.map((c, i) => (
                  <span key={c.id}>
                    {i > 0 && ", "}
                    <Link to={`/course/${c.id}`} className="text-cloud hover:underline">
                      {c.title}
                    </Link>
                  </span>
                ))}
              </p>
            )}
            {source.kind === "search" && <StoredSearchSuggestions id={source.id} className="h-14 w-full max-w-md border-0" />}

            <div className="flex flex-wrap gap-2">
              {(source.kind === "url" || source.kind === "search") && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={rereading || source.status === "pending"}
                  onClick={async () => {
                    setRereading(true);
                    try {
                      await rereadSource(source);
                    } finally {
                      setRereading(false);
                    }
                  }}
                >
                  <RefreshCw aria-hidden="true" className="size-4" /> Re-read
                </Button>
              )}
              <Button size="sm" variant="ghost" className="text-danger" onClick={() => setConfirming(true)}>
                <Trash2 aria-hidden="true" className="size-4" /> Delete
              </Button>
            </div>

            <section aria-label="Stored text" className="flex flex-col gap-2 border-t border-line pt-4">
              <h3 className="text-small font-medium">What was stored</h3>
              {text ? (
                <>
                  <div className={cn("relative text-small leading-6", !all && long && "max-h-[420px] overflow-hidden")}>
                    <Markdown>{all || !long ? text : text.slice(0, PREVIEW_CHARS)}</Markdown>
                    {!all && long && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-surface" />}
                  </div>
                  {long && (
                    <button type="button" onClick={() => setAll(!all)} className="inline-flex h-8 items-center gap-1 self-start rounded-full px-2 -mx-2 text-small text-ink-2 hover:bg-surface-2 hover:text-ink pointer-coarse:h-11">
                      {all ? "Show less" : `Show all (${Math.round(text.length / 1000)}k characters)`}
                      <ChevronDown aria-hidden="true" className={cn("size-3.5", all && "rotate-180")} />
                    </button>
                  )}
                </>
              ) : (
                <p className="text-small text-ink-2">{source.status === "ready" ? "Nothing was stored from this source." : "Nothing stored yet."}</p>
              )}
            </section>
            <ConfirmDialog
              open={confirming}
              onOpenChange={setConfirming}
              title={`Delete “${source.title}”?`}
              body="Its stored text and passages are removed from this device. Answers that cited it keep their wording."
              keep="Keep it"
              confirm="Delete"
              onConfirm={() => {
                void deleteSource(source.id);
                onOpenChange(false);
              }}
            />
          </>
        ) : (
          <SheetTitle className="sr-only">Source</SheetTitle>
        )}
      </SheetContent>
    </Sheet>
  );
}
