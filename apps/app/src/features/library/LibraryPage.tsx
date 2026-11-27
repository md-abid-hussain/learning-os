import type { Source } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { Globe, FileText, Link2, NotebookPen, Plus, Search, Trash2 } from "lucide-react";
import { Popover } from "radix-ui";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Reveal, ShimmerLines, SpotlightCard, StreamText } from "@/components/fx";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { db } from "@/data/db";
import { ResultChip } from "@/features/route";
import { useActiveJobs, useRecentJobs } from "@/jobs/hooks";
import { jobFraction } from "@/jobs/labels";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { MicButton } from "@/features/voice/MicButton";
import { AddSourceSheet } from "./AddSourceSheet";
import { StoredSearchSuggestions } from "@/components/SearchSuggestions";
import { failedJobBySource, failuresBySource } from "./lib/failure";
import { getJobs } from "@/jobs/runtime";
import { isCloudRefusal } from "@/jobs/labels";
import type { Job } from "@learning-os/schema";
import { deleteSource } from "./lib/sources";
import { siteChips } from "./lib/sites";
import { stripCitationMarks } from "./lib/ask";
import { CloudUnreachable } from "@/components/ui/cloud-unreachable";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { useAnnounceStream } from "@/kernel/live";
import { useRuntime } from "@/kernel/runtime";
import { useLibraryAsk } from "./lib/useLibraryAsk";

const KIND_ICON = { note: NotebookPen, file: FileText, url: Link2, search: Globe, capture: Link2, syllabus: FileText } as const;
const KIND_LABEL = { note: "Note", file: "File", url: "Web page", search: "Web search", capture: "Captured page", syllabus: "Syllabus" } as const;

/** Library: courses and sources, with one ask bar over everything (product-spec 2.1, 3.5). All of it from the device database. */
export function Component() {
  useTitle("Library");
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "courses" ? "courses" : "sources";
  const [adding, setAdding] = useState(false);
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

      {tab === "sources" ? <Sources onAdd={() => setAdding(true)} /> : <Courses />}
      <AddSourceSheet open={adding} onOpenChange={setAdding} />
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

function Sources({ onAdd }: { onAdd: () => void }) {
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
        <SourceRow key={s.id} source={s} progress={active.filter((j) => j.params.sourceId === s.id).map((j) => jobFraction(j))[0]} working={active.some((j) => j.params.sourceId === s.id)} failure={failures.get(s.id)} failedJob={failedJobs.get(s.id)} />
      ))}
    </ul>
  );
}

function SourceRow({ source, working, progress, failure, failedJob }: { source: Source; working: boolean; progress?: number; failure?: string; failedJob?: Job }) {
  const Icon = KIND_ICON[source.kind];
  // The cloud did not do it: say so once, plainly, with Retry, instead of a bare "Failed: see Jobs".
  const cloudDown = !working && source.status === "failed" && failedJob !== undefined && isCloudRefusal(failedJob.error);
  return (
    <li className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
      <div className="flex items-start gap-3">
        <Icon aria-hidden="true" className="mt-1 size-5 shrink-0 text-ink-2" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-body font-medium">{source.title}</span>
            <Chip tone="outline">{KIND_LABEL[source.kind]}</Chip>
            {working ? <Chip tone="cloud">Working{progress ? ` ${Math.round(progress * 100)}%` : "…"}</Chip> : source.status === "failed" ? <Chip tone="outline">{cloudDown ? "Not added" : `Failed: ${failure ?? "see Jobs"}`}</Chip> : source.status === "pending" ? <Chip tone="outline">Waiting</Chip> : <Chip tone="device">{source.passageCount} passages</Chip>}
          </div>
          {cloudDown && <CloudUnreachable className="mt-2" works="Your notes and files still work on this device." onRetry={() => void getJobs().retry(failedJob!.id)} />}
          {source.digest && <p className="mt-1 text-small text-ink-2">{source.digest}</p>}
          {source.url && (
            <a href={source.url} target="_blank" rel="noreferrer noopener" className="mt-1 block truncate text-small text-cloud underline-offset-2 hover:underline">
              {source.url}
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
  const sources = useLiveQuery(() => db.sources.where("status").equals("ready").toArray(), []) ?? [];
  const { state, run, ask, stop, clear } = useLibraryAsk();
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<string>("all");
  const { device } = useRuntime();
  const busy = state.phase === "searching" || (state.phase === "answering" && (run.status === "preparing" || run.status === "streaming"));
  useAnnounceStream(busy, "Looking through your library.");

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(q, scope === "all" ? undefined : [scope]);
        }}
      >
        <label className="relative min-w-[260px] flex-1">
          <span className="sr-only">Ask your library</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask across everything you have added" className="h-12 w-full rounded-full border border-line bg-surface pl-12 pr-4 text-body" />
        </label>
        <label className="sr-only" htmlFor="scope">
          Search in
        </label>
        <select id="scope" value={scope} onChange={(e) => setScope(e.target.value)} className="h-12 max-w-[220px] rounded-full border border-line bg-surface px-4 text-small">
          <option value="all">Everything</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title.slice(0, 40)}
            </option>
          ))}
        </select>
        <MicButton label="Speak your question" onText={(t) => { setQ(t); void ask(t, scope === "all" ? undefined : [scope]); }} />
        <Button type="submit" disabled={busy || !q.trim()} className="h-12 px-6">
          Ask
        </Button>
      </form>
      {/* With a ready model on this device the answer does not need the cloud. */}
      {device !== "ready" && <OfflineNotice doing="Answering from your library" then="Your question is saved and runs when you are back online." />}

      {state.phase !== "idle" && (
        <section aria-label="Answer" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5 shadow-card">
          <div className="flex items-start justify-between gap-3">
            <p className="text-small text-ink-2">{state.question}</p>
            {busy ? (
              <Button variant="outline" size="sm" className="pointer-coarse:h-11" onClick={stop}>
                Stop
              </Button>
            ) : (
              <Button variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={clear}>
                Clear
              </Button>
            )}
          </div>
          {state.phase === "searching" && <ShimmerLines lines={2} />}
          {state.phase === "nothing" && <p className="text-body text-ink-2">Nothing in your library matches that. Try other words, or add a source about it.</p>}
          {state.phase === "answering" && (
            <>
              <p className="text-small text-ink-2">
                {run.status === "preparing" ? `Found ${state.sent.length} passages. ${run.plannedTarget === "device" ? "Thinking on this device…" : "Asking the cloud…"}` : null}
              </p>
              {run.status === "preparing" && <ShimmerLines lines={3} />}
              {(run.status === "streaming" || run.status === "interrupted") && (
                <div className="whitespace-pre-wrap text-body leading-7">
                  <StreamText text={run.text} />
                </div>
              )}
              {run.status === "failed" && <CloudUnreachable works="Your sources stay on this device and can still be searched." onRetry={() => void ask(state.question, scope === "all" ? undefined : [scope])} />}
              {run.status === "queued" && <p className="text-ink-2">Saved for when you are online.</p>}
            </>
          )}
          {state.phase === "done" && (
            <>
              <div className="text-body leading-7">
                <Markdown>{stripCitationMarks(state.answered.text)}</Markdown>
              </div>
              {state.answered.citations.length > 0 && (
                <ul className="flex flex-wrap gap-2" aria-label="Citations">
                  {state.answered.citations.map((c) => (
                    <li key={c.passageId}>
                      <Popover.Root>
                        <Popover.Trigger className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-small hover:bg-surface-2 pointer-coarse:h-11" aria-label={`Open the passage from ${c.title}`}>
                          <span className="font-mono text-mono">{c.label}</span> {c.title.slice(0, 28)}
                        </Popover.Trigger>
                        <Popover.Portal>
                          <Popover.Content sideOffset={8} className="z-50 max-w-[420px] rounded-card border border-line bg-surface p-4 text-small shadow-float">
                            <div className="mb-1 font-medium">{c.title}</div>
                            <p className="whitespace-pre-wrap text-ink-2">{state.sent.find((s) => s.passage.id === c.passageId)?.passage.text}</p>
                          </Popover.Content>
                        </Popover.Portal>
                      </Popover.Root>
                    </li>
                  ))}
                </ul>
              )}
              {state.answered.partlyUnverified && <p className="text-small text-warn">Partly unverified: some of this has no citation, or cited something that was not in the passages. Check it against your sources.</p>}
              <div className="flex flex-wrap items-center gap-3">
                {run.trace && <ResultChip trace={run.trace} />}
                <span className="text-small text-ink-2">
                  Used {state.sent.length} passages from {new Set(state.sent.map((s) => s.source.id)).size} {new Set(state.sent.map((s) => s.source.id)).size === 1 ? "source" : "sources"}
                </span>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
