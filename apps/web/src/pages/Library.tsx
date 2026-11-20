import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { CheckCircle2, Hammer, Library as LibraryIcon, Loader, Package, PenLine, Plus, RefreshCw, Search } from "lucide-react";
import { indexedDbCheckpointStore, listJobs, type BuilderJob } from "@/ai/buildStore";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useAuth } from "@/auth/AuthProvider";
import { announce } from "@/lib/live";
import { getPacks, messageFor } from "@/packs/cloud";
import { OfflineTick } from "@/components/study/PackTabs";
import { useTitle } from "@/lib/useTitle";
import { usePackList } from "@/packs/store";
import { buildPath, newPackPath, reviewPath } from "@/builder/paths";
import { inTab, libraryItems, matches, TAB_LABEL, type LibraryItem, type LibraryTab } from "@/builder/libraryItems";
import { packBase } from "@/study/paths";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { Page, PageHead } from "./Page";

const CARD = "block space-y-2 rounded-lg border bg-card p-4 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11";

/**
 * Library (S2.7): every pack you can open in this workspace, with its state. Teachers (and Owners and Admins in a group or
 * organisation workspace) see the teacher view: packs, drafts and builds in progress, in route tabs with a search.
 * Everyone else sees the learner view: published packs and their own notes. A Personal workspace also offers "Add sources".
 */
export function Library() {
  useTitle("Library");
  const { workspace, kind, personalId } = useWorkspace();
  const teacher = kind !== "learner";
  const isPersonal = workspace.type === "personal";
  const addSources = newPackPath(teacher ? workspace.id : personalId);
  const sample = `/w/${workspace.id}/packs/sample-math-8`;
  const { load, reload } = usePackList(workspace);
  const { user } = useAuth();
  const [getting, setGetting] = useState(false);
  const [params, setParams] = useSearchParams();
  const tab = (["all", "drafts", "published"] as const).find((t) => t === params.get("tab")) ?? "all";
  const [query, setQuery] = useState("");

  // Builds and saved forms live in this browser, beside the pack cache.
  const [jobs, setJobs] = useState<BuilderJob[]>([]);
  const [builds, setBuilds] = useState<Map<string, "running" | "paused" | "failed" | "complete" | "complete-with-flags">>(new Map());
  useEffect(() => {
    let alive = true;
    void Promise.all([listJobs(workspace.id), indexedDbCheckpointStore.list()])
      .then(([found, saved]) => {
        if (!alive) return;
        setJobs(found);
        setBuilds(new Map(saved.map((s) => [s.buildId, s.status])));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [workspace.id, load.status]);

  const packs = load.status === "ready" ? load.value : [];
  const all = useMemo(() => libraryItems({ packs, jobs, builds, teacher, personal: isPersonal }), [packs, jobs, builds, teacher, isPersonal]);
  const shown = all.filter((item) => inTab(item, tab) && matches(item, query));
  const count = (t: LibraryTab) => all.filter((item) => inTab(item, t)).length;

  /** "Get packs": download what was published in this workspace. Failures are said calmly; packs already here keep working. */
  async function getPackList() {
    if (!user) return;
    setGetting(true);
    let text: string;
    try {
      const result = await getPacks(user.uid, workspace.id);
      const n = result.downloaded.length;
      text =
        result.failed.length > 0
          ? `Got ${n} ${n === 1 ? "pack" : "packs"}; ${result.failed.length} couldn't be downloaded. Try again.`
          : n > 0
            ? `Got ${n} ${n === 1 ? "pack" : "packs"}. ${n === 1 ? "It works" : "They work"} offline now.`
            : result.available === 0
              ? "Nothing has been published here yet."
              : "You have every pack.";
    } catch (error) {
      text = messageFor(error);
    } finally {
      setGetting(false);
    }
    toast(text);
    announce(text);
  }

  const cardFor = (item: LibraryItem) => {
    if (item.kind === "form")
      return (
        <Link to={newPackPath(workspace.id, item.id)} className={CARD}>
          <Tag icon={PenLine} text="Draft" />
          <span className="block font-display text-title-s font-semibold">{item.title}</span>
          <span className="block text-body text-muted-foreground">Draft · not built. Sources added.</span>
        </Link>
      );
    if (item.kind === "building")
      return (
        <Link to={buildPath(workspace.id, item.id)} className={CARD}>
          <Tag icon={Loader} text="Building" />
          <span className="block font-display text-title-s font-semibold">{item.title}</span>
          <span className="block text-body text-muted-foreground">{item.status === "paused" ? "Paused. Open it to carry on." : item.status === "failed" ? "Needs your attention" : "Building in the cloud…"}</span>
        </Link>
      );
    const published = item.state === "published";
    return (
      <Link to={published || !teacher ? packBase(workspace.id, item.id) : reviewPath(workspace.id, item.id)} className={CARD}>
        <span className="block font-mono text-caption text-muted-foreground">{item.level}</span>
        <span className="block font-display text-title-s font-semibold">{item.title}</span>
        <span className="block text-body text-muted-foreground">
          {item.concepts} {item.concepts === 1 ? "concept" : "concepts"} · {item.questions} {item.questions === 1 ? "question" : "questions"}
        </span>
        {teacher && item.state !== "sample" && (published ? <Tag icon={CheckCircle2} text={`Published v${item.version}`} tone="success" /> : <Tag icon={PenLine} text="Draft" />)}
        <OfflineTick />
      </Link>
    );
  };

  return (
    <Page width="wide">
      <PageHead
        title="Library"
        sub={teacher ? `Packs in ${workspace.name}` : `Packs from ${workspace.name}`}
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void getPackList()} disabled={getting} className="pointer-coarse:h-11">
              {getting ? <Spinner aria-hidden /> : <RefreshCw aria-hidden />}
              Get packs
            </Button>
            {(teacher || isPersonal) && (
              <Button asChild variant={teacher ? "default" : "secondary"} className="pointer-coarse:h-11">
                <Link to={addSources}>
                  <Plus aria-hidden />
                  Add sources
                </Link>
              </Button>
            )}
          </div>
        }
      />

      {teacher && all.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Library" className="flex gap-1">
            {(["all", "drafts", "published"] as const).map((t) => (
              <Link
                key={t}
                to={t === "all" ? "?" : `?tab=${t}`}
                onClick={(e) => {
                  e.preventDefault();
                  setParams(t === "all" ? {} : { tab: t });
                }}
                aria-current={tab === t ? "page" : undefined}
                className="rounded-md px-3 py-1.5 text-body outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-accent aria-[current=page]:font-semibold aria-[current=page]:outline aria-[current=page]:outline-1 pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:items-center"
              >
                {TAB_LABEL[t]} {count(t)}
              </Link>
            ))}
          </nav>
          <div className="relative w-full min-[600px]:w-64">
            <Search aria-hidden className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search packs"
              placeholder="Search packs"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setQuery("")}
              className="pl-8 pointer-coarse:h-11"
            />
          </div>
        </div>
      )}

      {shown.length > 0 && (
        <ul className="grid gap-3 @min-[560px]/stage:grid-cols-2 @min-[880px]/stage:grid-cols-3">
          {shown.map((item) => (
            <li key={`${item.kind}:${item.id}`}>{cardFor(item)}</li>
          ))}
          {!teacher && (
            <li>
              <Link to={newPackPath(personalId)} className="flex h-full min-h-28 flex-col justify-center gap-1 rounded-lg border-2 border-dashed p-4 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring forced-colors:border-[ButtonText]">
                <span className="font-display text-title-s font-semibold">Add your own notes</span>
                <span className="text-body text-muted-foreground">Builds a pack in your Personal workspace.</span>
              </Link>
            </li>
          )}
        </ul>
      )}

      {load.status === "loading" && (
        <div role="status" className="space-y-3">
          <p className="sr-only">Loading packs…</p>
          <Skeleton aria-hidden className="h-28 w-full" />
        </div>
      )}

      {load.status === "error" && (
        <Empty className="rounded-lg border bg-card">
          <EmptyHeader>
            <h2 className="font-display text-title-s font-semibold">We couldn't open your packs</h2>
            <EmptyDescription>They are stored in this browser, and it wouldn't open them. Try again.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={reload} className="pointer-coarse:h-11">
              Try again
            </Button>
          </EmptyContent>
        </Empty>
      )}

      {load.status === "ready" && all.length > 0 && shown.length === 0 && (
        <Empty className="rounded-lg border bg-card">
          <EmptyHeader>
            <h2 className="font-display text-title-s font-semibold">{query.trim() ? `No packs match “${query.trim()}”` : "Nothing here yet"}</h2>
            <EmptyDescription>Try another word, or clear the filters.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="outline"
              onClick={() => {
                setQuery("");
                setParams({});
              }}
              className="pointer-coarse:h-11"
            >
              Clear filters
            </Button>
          </EmptyContent>
        </Empty>
      )}

      {load.status === "ready" && all.length === 0 && (
        <Empty className="rounded-lg border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">{teacher ? <Hammer aria-hidden /> : <LibraryIcon aria-hidden />}</EmptyMedia>
            <h2 className="font-display text-title-s font-semibold">{teacher ? "Build your first pack" : "No packs yet"}</h2>
            <EmptyDescription>
              {teacher
                ? "Add a chapter, slides or a lecture recording. The cloud builds explanations, questions and hints once, and every learner in your batches studies from it."
                : "Packs your teacher assigns appear here. You can also add your own notes or open the sample chapter."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <div className="flex flex-wrap justify-center gap-2 @max-[559px]/stage:w-full @max-[559px]/stage:flex-col">
              <Button asChild className="pointer-coarse:h-11">
                <Link to={teacher ? addSources : newPackPath(personalId)}>
                  <Plus aria-hidden />
                  {teacher ? "Add sources" : "Add your own notes"}
                </Link>
              </Button>
              {isPersonal && (
                <Button asChild variant="ghost" className="pointer-coarse:h-11">
                  <Link to={sample}>
                    <Package aria-hidden />
                    {teacher ? "Open a sample pack" : "Open the sample chapter"}
                  </Link>
                </Button>
              )}
            </div>
          </EmptyContent>
        </Empty>
      )}
    </Page>
  );
}

function Tag({ icon: Icon, text, tone }: { icon: typeof Package; text: string; tone?: "success" }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-caption ${tone === "success" ? "bg-success-soft text-success" : "bg-muted text-muted-foreground"}`}>
      <Icon aria-hidden className="size-3" />
      {text}
    </span>
  );
}
