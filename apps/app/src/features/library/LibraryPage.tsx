import type { Job, Source } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight, FileText, Globe, Link2, NotebookPen, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { AskBox, Conversation, useAgent } from "@/agent";
import type { Prefill } from "@/agent/ui/Conversation";
import { RecentPanel } from "@/agent/ui/Conversation";
import { Panel, SectionHeading } from "@/agent/ui/parts";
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

/** "Today", "Yesterday", "3 days", "2 weeks", then the date. */
function addedOn(ms: number, now = Date.now()): string {
  const days = Math.floor((new Date(now).setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days`;
  if (days < 28) return `${Math.floor(days / 7)} ${days < 14 ? "week" : "weeks"}`;
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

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
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
          <h1 className="text-h1">Library</h1>
          <p className="text-small text-ink-2">
            {sources === undefined ? " " : sources.length === 0 ? "Add pages, files and notes to ask across them." : `${sources.length} ${sources.length === 1 ? "source" : "sources"}, ${passages} ${passages === 1 ? "passage" : "passages"}, searchable offline`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={findSources} className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-line bg-surface px-3 text-small font-medium hover:bg-surface-2">
            <Globe aria-hidden="true" className="size-[15px]" strokeWidth={1.75} /> Find sources
          </button>
          <button type="button" onClick={() => setAdding(true)} className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-ink px-3 text-small font-medium text-surface hover:bg-ink/90">
            <Plus aria-hidden="true" className="size-4" /> Add source
          </button>
        </div>
      </header>

      <div className="flex flex-col gap-3">
        <AskBox agent={agent} layout="inline" label="Ask your library" placeholder="Ask your library" prefill={prefill}>
          <label className="sr-only" htmlFor="library-scope">
            Search in
          </label>
          <select id="library-scope" value={scope} onChange={(e) => setScope(e.target.value)} className="h-[30px] max-w-[180px] shrink-0 truncate rounded-[7px] border border-line bg-surface px-2 text-small text-ink max-[560px]:max-w-[110px]">
            <option value="all">Everything</option>
            {ready.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title.slice(0, 48)}
              </option>
            ))}
          </select>
        </AskBox>
        {!online && <OfflineNotice doing="Searching the web" then="Offline, answers come from your units and sources on this device." />}
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-5">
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
    <section aria-label="Sources" className="flex flex-col gap-3">
      <div role="tablist" aria-label="Kind of source" className="flex gap-1 overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setTab(t.value)}
            className={cn("inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 text-small font-medium", tab === t.value ? "bg-surface-2 text-ink" : "text-ink-2 hover:text-ink")}
          >
            {t.label}
            <span className="font-normal text-ink-2">{counts.get(t.value) ?? 0}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="py-2 text-small text-ink-2">None of this kind yet.</p>
      ) : (
        <ul aria-label="Sources" className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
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
        </ul>
      )}
    </section>
  );
}

function SourceRow({ source, usedIn, working, progress, failure, failedJob, onOpen }: { source: Source; usedIn?: string; onOpen: () => void; working: boolean; progress?: number; failure?: string; failedJob?: Job }) {
  const Icon = KIND_ICON[source.kind];
  // The cloud did not do it: say so once, plainly, with Retry, instead of a bare "Failed: see Jobs".
  const cloudDown = !working && source.status === "failed" && failedJob !== undefined && isCloudRefusal(failedJob.error);
  const site = source.url && !isSearchRedirect(source.url) ? hostOf(source.url) : KIND_LABEL[source.kind];
  const passages = working ? `Reading${progress ? ` ${Math.round(progress * 100)}%` : ""}` : source.status === "failed" ? (cloudDown ? "Not added" : "Not read") : source.status === "pending" ? "Waiting" : `${source.passageCount} ${source.passageCount === 1 ? "passage" : "passages"}`;
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-left hover:bg-surface-2/60">
        <span className="flex min-w-0 flex-[1_1_240px] items-center gap-2.5">
          <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-surface-2 text-ink-2">
            <Icon className="size-3.5" strokeWidth={1.75} />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-body font-medium">{source.title}</span>
            <span className="truncate text-caption text-ink-2">{site}</span>
          </span>
        </span>
        <span className="ml-auto flex items-center gap-4 whitespace-nowrap text-caption text-ink-2">
          <span className="w-16">{KIND_LABEL[source.kind]}</span>
          <span className={cn("w-[84px] truncate", working && "text-cloud", source.status === "failed" && "text-warn")} title={failure}>
            {passages}
          </span>
          <span className="w-[110px] truncate">{usedIn ?? "Everything"}</span>
          <span className="w-16 text-right">{addedOn(source.createdAt)}</span>
        </span>
      </button>
      {cloudDown && <CloudUnreachable className="mx-4 mb-3" works="Your notes and files still work on this device." onRetry={() => void getJobs().retry(failedJob!.id)} />}
    </li>
  );
}
