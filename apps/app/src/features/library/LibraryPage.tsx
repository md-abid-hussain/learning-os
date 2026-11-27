import type { Source } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { Globe, FileText, Link2, NotebookPen, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Reveal, SpotlightCard } from "@/components/fx";
import { AskBox, Conversation, RecentThreads, useAgent } from "@/agent";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { db } from "@/data/db";
import { useActiveJobs, useRecentJobs } from "@/jobs/hooks";
import { jobFraction } from "@/jobs/labels";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { AddSourceSheet } from "./AddSourceSheet";
import { SourceReader } from "./SourceReader";
import { hostOf, isSearchRedirect } from "@/agent/refs";
import { StoredSearchSuggestions } from "@/components/SearchSuggestions";
import { failedJobBySource, failuresBySource } from "./lib/failure";
import { getJobs } from "@/jobs/runtime";
import { isCloudRefusal } from "@/jobs/labels";
import type { Job } from "@learning-os/schema";
import { deleteSource } from "./lib/sources";
import { siteChips } from "./lib/sites";
import { CloudUnreachable } from "@/components/ui/cloud-unreachable";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { useAnnounceStream } from "@/kernel/live";
import { useRuntime } from "@/kernel/runtime";

const KIND_ICON = { note: NotebookPen, file: FileText, url: Link2, search: Globe, capture: Link2, syllabus: FileText } as const;
const KIND_LABEL = { note: "Note", file: "File", url: "Web page", search: "Web search", capture: "Captured page", syllabus: "Syllabus" } as const;

/** Library: courses and sources, with one ask bar over everything (product-spec 2.1, 3.5). All of it from the device database. */
export function Component() {
  useTitle("Library");
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "courses" ? "courses" : "sources";
  const [adding, setAdding] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const sourceCount = useLiveQuery(() => db.sources.count(), []);

  return (
    <div className="flex flex-col gap-8">
      <Reveal as="header" className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="font-serif text-h2 sm:text-h1">Library</h1>
          <p className="text-body text-ink-2">Everything you have brought in, searchable together.</p>
        </div>
        {tab === "courses" ? (
          <Button asChild>
            <Link to="/course/new">
              <Plus aria-hidden="true" className="size-4" /> New course
            </Link>
          </Button>
        ) : (
          // With no sources the empty state below carries the one Add source button.
          (sourceCount ?? 0) > 0 && (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" className="size-4" /> Add source
            </Button>
          )
        )}
      </Reveal>

      <Reveal index={1}>
        <AskBar />
      </Reveal>

      <div role="tablist" aria-label="Library" className="flex gap-1.5">
        {(["sources", "courses"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setParams(t === "sources" ? {} : { tab: t }, { replace: true })}
            className={cn("h-10 rounded-full px-4 text-small font-medium capitalize transition-colors pointer-coarse:h-11", tab === t ? "bg-ink text-paper" : "border border-line hover:bg-surface-2")}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "sources" ? <Sources onAdd={() => setAdding(true)} onOpen={setReading} /> : <Courses />}
      <AddSourceSheet open={adding} onOpenChange={setAdding} />
      <SourceReader sourceId={reading} onOpenChange={(o) => !o && setReading(null)} />
    </div>
  );
}

function Courses() {
  const courses = useLiveQuery(() => db.courses.orderBy("updatedAt").reverse().toArray(), []);
  if (!courses) return null;
  if (courses.length === 0) return <p className="rounded-card border border-dashed border-line p-5 text-small text-ink-2">No courses yet. Paste a syllabus with New course.</p>;
  return (
    <ul className="grid gap-4 sm:grid-cols-2 min-[1100px]:grid-cols-3">
      {courses.map((c) => (
        <li key={c.id}>
          <SpotlightCard className="flex h-full flex-col gap-2">
            <Link to={`/course/${c.id}`} className="font-serif text-[26px] leading-8 after:absolute after:inset-0">
              {c.title}
            </Link>
            <p className="text-small text-ink-2">
              {c.unitCount} {c.unitCount === 1 ? "unit" : "units"}
            </p>
          </SpotlightCard>
        </li>
      ))}
    </ul>
  );
}

function Sources({ onAdd, onOpen }: { onAdd: () => void; onOpen: (id: string) => void }) {
  const sources = useLiveQuery(() => db.sources.orderBy("createdAt").reverse().toArray(), []);
  const active = useActiveJobs() ?? [];
  const recent = useRecentJobs() ?? [];
  const failures = failuresBySource(recent);
  const failedJobs = failedJobBySource(recent);
  if (!sources) return null;
  if (sources.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2 rounded-card border border-dashed border-line p-6">
        <h2 className="font-serif text-h3">No sources yet</h2>
        <p className="max-w-[520px] text-small text-ink-2">Notes, files, web pages and searches are indexed on this device. Ask across all of them, with citations.</p>
        <Button size="sm" className="pointer-coarse:h-11" onClick={onAdd}>
          <Plus aria-hidden="true" className="size-4" /> Add source
        </Button>
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {sources.map((s) => (
        <SourceRow key={s.id} source={s} onOpen={() => onOpen(s.id)} progress={active.filter((j) => j.params.sourceId === s.id).map((j) => jobFraction(j))[0]} working={active.some((j) => j.params.sourceId === s.id)} failure={failures.get(s.id)} failedJob={failedJobs.get(s.id)} />
      ))}
    </ul>
  );
}

function SourceRow({ source, working, progress, failure, failedJob, onOpen }: { source: Source; onOpen: () => void; working: boolean; progress?: number; failure?: string; failedJob?: Job }) {
  const Icon = KIND_ICON[source.kind];
  // The cloud did not do it: say so once, plainly, with Retry, instead of a bare "Failed: see Jobs".
  const cloudDown = !working && source.status === "failed" && failedJob !== undefined && isCloudRefusal(failedJob.error);
  return (
    <li className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
      <div className="flex items-start gap-3">
        <Icon aria-hidden="true" className="mt-1 size-5 shrink-0 text-ink-2" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onOpen} className="truncate text-left text-body font-medium hover:underline underline-offset-2">
              {source.title}
            </button>
            <Chip tone="outline">{KIND_LABEL[source.kind]}</Chip>
            {working ? <Chip tone="cloud">Working{progress ? ` ${Math.round(progress * 100)}%` : "…"}</Chip> : source.status === "failed" ? <Chip tone="outline">{cloudDown ? "Not added" : `Failed: ${failure ?? "see Jobs"}`}</Chip> : source.status === "pending" ? <Chip tone="outline">Waiting</Chip> : <Chip tone="device">{source.passageCount} passages</Chip>}
          </div>
          {cloudDown && <CloudUnreachable className="mt-2" works="Your notes and files still work on this device." onRetry={() => void getJobs().retry(failedJob!.id)} />}
          {source.digest && <p className="mt-1 text-small text-ink-2">{source.digest}</p>}
          {source.url && (
            <a href={source.url} target="_blank" rel="noreferrer noopener" className="mt-1 block truncate text-small text-cloud underline-offset-2 hover:underline">
              {isSearchRedirect(source.url) ? "Open page" : hostOf(source.url)}
            </a>
          )}
          {source.grounding && source.grounding.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Sources of this search">
              {siteChips(source.grounding).map((g) => (
                <li key={g.label.toLowerCase()}>
                  <a href={g.uri} target="_blank" rel="noreferrer noopener" className="inline-flex rounded-full border border-line px-2.5 py-0.5 text-caption hover:bg-surface-2">
                    {g.label}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {source.kind === "search" && <StoredSearchSuggestions id={source.id} className="mt-2 h-14 w-full max-w-md border-0" />}
        </div>
        <button type="button" aria-label={`Remove ${source.title}`} onClick={() => void deleteSource(source.id)} className="grid size-10 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-danger pointer-coarse:size-11">
          <Trash2 aria-hidden="true" className="size-4" />
        </button>
      </div>
    </li>
  );
}

function AskBar() {
  const agent = useAgent("library", { web: "auto" });
  const { online } = useRuntime();
  useAnnounceStream(agent.busy, "Working on your question.");
  return (
    <div className="flex flex-col gap-4">
      <AskBox agent={agent} label="Ask your library" placeholder="Ask anything, or “find sources about…”" />
      {!online && <OfflineNotice doing="Searching the web" then="Offline, answers come from your units and sources on this device." />}
      <RecentThreads agent={agent} />
      <Conversation agent={agent} />
    </div>
  );
}
