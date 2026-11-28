import type { Job, Source } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight, FileText, Globe, Link2, NotebookPen, Plus, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { AskBox, Conversation, useAgent } from "@/agent";
import type { Prefill } from "@/agent/ui/Conversation";
import { RecentPanel } from "@/agent/ui/Conversation";
import { IconButton, Panel, Pill, SectionHeading } from "@/agent/ui/parts";
import { hostOf, isSearchRedirect } from "@/agent/refs";
import { CloudUnreachable } from "@/components/ui/cloud-unreachable";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { db } from "@/data/db";
import { useActiveJobs, useRecentJobs } from "@/jobs/hooks";
import { isCloudRefusal, jobFraction } from "@/jobs/labels";
import { getJobs } from "@/jobs/runtime";
import { useAnnounceStream } from "@/kernel/live";
import { useRuntime } from "@/kernel/runtime";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { AddSourceSheet } from "./AddSourceSheet";
import { SourceReader } from "./SourceReader";
import { failedJobBySource, failuresBySource } from "./lib/failure";
import { deleteSource } from "./lib/sources";

const KIND_ICON = { note: NotebookPen, file: FileText, url: Link2, search: Globe, capture: Link2, syllabus: FileText } as const;
const KIND_LABEL = { note: "Note", file: "File", url: "Web page", search: "Web search", capture: "Captured page", syllabus: "Syllabus" } as const;

type Tab = "all" | "web" | "files" | "notes" | "searches";
const TABS: { value: Tab; label: string; kinds: readonly Source["kind"][] }[] = [
  { value: "all", label: "All", kinds: [] },
  { value: "web", label: "Web pages", kinds: ["url", "capture"] },
  { value: "files", label: "Files", kinds: ["file", "syllabus"] },
  { value: "notes", label: "Notes", kinds: ["note"] },
  { value: "searches", label: "Searches", kinds: ["search"] },
];

const dateOf = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** Library (design §5): sources with one ask bar over everything, the kind tabs, and recent questions on the side. */
export function Component() {
  useTitle("Library");
  const [params] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [scope, setScope] = useState("all");
  const [prefill, setPrefill] = useState<Prefill>();
  const sources = useLiveQuery(() => db.sources.orderBy("createdAt").reverse().toArray(), []);
  const agent = useAgent("library", { web: "auto", ...(scope === "all" ? {} : { sourceIds: [scope] }) });
  const { online } = useRuntime();
  useAnnounceStream(agent.busy, "Working on your question.");
  const ready = (sources ?? []).filter((s) => s.status === "ready");
  const passages = ready.reduce((n, s) => n + s.passageCount, 0);
  const findSources = () => setPrefill({ text: "Find sources about ", key: Date.now() });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-h1">Library</h1>
          <p className="mt-1 text-small text-ink-2">
            {sources === undefined ? " " : sources.length === 0 ? "Add pages, files and notes to ask across them." : `${sources.length} ${sources.length === 1 ? "source" : "sources"}, ${passages} ${passages === 1 ? "passage" : "passages"}, searchable offline`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={findSources} className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-line bg-surface px-3 text-small font-medium hover:bg-surface-2">
            <Search aria-hidden="true" className="size-4" /> Find sources
          </button>
          <button type="button" onClick={() => setAdding(true)} className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-ink px-3 text-small font-medium text-surface hover:bg-ink/90">
            <Plus aria-hidden="true" className="size-4" /> Add source
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-6">
          <div className="flex flex-col gap-3">
            <AskBox agent={agent} label="Ask your library" placeholder="Ask about your sources, or find new ones" prefill={prefill}>
              <label className="sr-only" htmlFor="library-scope">
                Search in
              </label>
              <select id="library-scope" value={scope} onChange={(e) => setScope(e.target.value)} className="h-8 max-w-[220px] truncate rounded-[8px] bg-surface-2 px-2 text-small text-ink-2 hover:text-ink">
                <option value="all">All sources</option>
                {ready.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title.slice(0, 48)}
                  </option>
                ))}
              </select>
            </AskBox>
            {!online && <OfflineNotice doing="Searching the web" then="Offline, answers come from your units and sources on this device." />}
          </div>
          <Conversation agent={agent} />
          {params.get("tab") === "courses" ? <Courses /> : <Sources sources={sources} onAdd={() => setAdding(true)} onFind={findSources} onOpen={setReading} />}
        </div>
        <RecentPanel agent={agent} className="min-w-0 flex-[1_1_260px]" />
      </div>

      <AddSourceSheet open={adding} onOpenChange={setAdding} />
      <SourceReader sourceId={reading} onOpenChange={(o) => !o && setReading(null)} />
    </div>
  );
}

/** Kept for links from New course until the Courses page lands: the learner's courses as rows. */
function Courses() {
  const courses = useLiveQuery(() => db.courses.orderBy("updatedAt").reverse().toArray(), []);
  if (!courses) return null;
  return (
    <section aria-label="Courses">
      <SectionHeading>Courses</SectionHeading>
      {courses.length === 0 ? (
        <p className="text-small text-ink-2">No courses yet.</p>
      ) : (
        <Panel className="divide-y divide-line">
          {courses.map((c) => (
            <Link key={c.id} to={`/course/${c.id}`} className="flex min-h-[52px] items-center gap-3 px-4 py-3 hover:bg-surface-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-medium">{c.title}</span>
                <span className="block text-caption text-ink-2">
                  {c.unitCount} {c.unitCount === 1 ? "unit" : "units"}
                </span>
              </span>
              <ChevronRight aria-hidden="true" className="size-4 text-ink-2" />
            </Link>
          ))}
        </Panel>
      )}
    </section>
  );
}

function Sources({ sources, onAdd, onFind, onOpen }: { sources: Source[] | undefined; onAdd: () => void; onFind: () => void; onOpen: (id: string) => void }) {
  const [tab, setTab] = useState<Tab>("all");
  const active = useActiveJobs() ?? [];
  const recent = useRecentJobs() ?? [];
  const failures = failuresBySource(recent);
  const failedJobs = failedJobBySource(recent);
  const courses = useLiveQuery(async () => new Map((await db.courses.toArray()).map((c) => [c.id, c.title])), []);
  const counts = useMemo(() => new Map(TABS.map((t) => [t.value, (sources ?? []).filter((s) => t.kinds.length === 0 || t.kinds.includes(s.kind)).length])), [sources]);
  if (!sources) return null;
  if (sources.length === 0) {
    return (
      <Panel className="flex flex-col items-start gap-1 px-5 py-6">
        <h2 className="text-h3">No sources yet</h2>
        <p className="text-small text-ink-2">Pages, files, notes and searches are kept on this device. Ask across all of them, with citations.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={onAdd} className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-ink px-3 text-small font-medium text-surface hover:bg-ink/90">
            <Plus aria-hidden="true" className="size-4" /> Add source
          </button>
          <button type="button" onClick={onFind} className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-line bg-surface px-3 text-small font-medium hover:bg-surface-2">
            <Search aria-hidden="true" className="size-4" /> Find sources
          </button>
        </div>
      </Panel>
    );
  }
  const kinds = TABS.find((t) => t.value === tab)!.kinds;
  const shown = kinds.length === 0 ? sources : sources.filter((s) => kinds.includes(s.kind));
  return (
    <section aria-label="Sources" className="flex flex-col gap-2.5">
      <div role="tablist" aria-label="Kind of source" className="flex flex-wrap gap-x-1 border-b border-line">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setTab(t.value)}
            className={cn("-mb-px inline-flex h-9 items-center gap-1.5 border-b-2 px-2 text-small font-medium whitespace-nowrap", tab === t.value ? "border-ink text-ink" : "border-transparent text-ink-2 hover:text-ink")}
          >
            {t.label}
            <span className="text-caption text-ink-2">{counts.get(t.value) ?? 0}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="py-2 text-small text-ink-2">None of this kind yet.</p>
      ) : (
        <Panel className="divide-y divide-line">
          {shown.map((s) => (
            <SourceRow
              key={s.id}
              source={s}
              usedIn={s.courseId ? courses?.get(s.courseId) : undefined}
              onOpen={() => onOpen(s.id)}
              progress={active.filter((j) => j.params.sourceId === s.id).map((j) => jobFraction(j))[0]}
              working={active.some((j) => j.params.sourceId === s.id)}
              failure={failures.get(s.id)}
              failedJob={failedJobs.get(s.id)}
            />
          ))}
        </Panel>
      )}
    </section>
  );
}

function SourceRow({ source, usedIn, working, progress, failure, failedJob, onOpen }: { source: Source; usedIn?: string; onOpen: () => void; working: boolean; progress?: number; failure?: string; failedJob?: Job }) {
  const Icon = KIND_ICON[source.kind];
  // The cloud did not do it: say so once, plainly, with Retry, instead of a bare "Failed: see Jobs".
  const cloudDown = !working && source.status === "failed" && failedJob !== undefined && isCloudRefusal(failedJob.error);
  const site = source.url && !isSearchRedirect(source.url) ? hostOf(source.url) : KIND_LABEL[source.kind];
  return (
    <div>
      <div className="group flex min-h-[56px] flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-surface-2 text-ink-2">
          <Icon className="size-4" />
        </span>
        <button type="button" onClick={onOpen} className="min-w-0 flex-[1_1_200px] text-left">
          <span className="block truncate text-body font-medium hover:underline hover:underline-offset-2">{source.title}</span>
          <span className="block truncate text-caption text-ink-2">{site}</span>
        </button>
        <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 text-caption text-ink-2">
          {working ? (
            <Pill tone="building">Reading{progress ? ` ${Math.round(progress * 100)}%` : ""}</Pill>
          ) : source.status === "failed" ? (
            <Pill tone="stopped" className="max-w-[220px] truncate">
              {cloudDown ? "Not added" : `Not read${failure ? `: ${failure}` : ""}`}
            </Pill>
          ) : source.status === "pending" ? (
            <Pill tone="queued">Waiting</Pill>
          ) : (
            <>
              <span>{KIND_LABEL[source.kind]}</span>
              <span>{source.passageCount} {source.passageCount === 1 ? "passage" : "passages"}</span>
            </>
          )}
          {usedIn && <span className="max-w-[160px] truncate">Used in {usedIn}</span>}
          <span>Added {dateOf(source.createdAt)}</span>
          <IconButton label={`Delete ${source.title}`} onClick={() => void deleteSource(source.id)} className="-mr-1 hover:text-danger">
            <Trash2 aria-hidden="true" className="size-4" />
          </IconButton>
        </div>
      </div>
      {cloudDown && <CloudUnreachable className="mx-4 mb-3" works="Your notes and files still work on this device." onRetry={() => void getJobs().retry(failedJob!.id)} />}
    </div>
  );
}
