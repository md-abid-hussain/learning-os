import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Hammer, Library as LibraryIcon, Package, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useAuth } from "@/auth/AuthProvider";
import { announce } from "@/lib/live";
import { getPacks, messageFor } from "@/packs/cloud";
import { OfflineTick } from "@/components/study/PackTabs";
import { useTitle } from "@/lib/useTitle";
import { usePackList } from "@/packs/store";
import { packBase } from "@/study/paths";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { Page, PageHead } from "./Page";

/**
 * Library, empty: every pack you can open in this workspace. Teachers (and Owners and Admins in a group or
 * organisation workspace) see the teacher view; everyone else the learner view, and a Personal workspace also
 * offers "Add sources". The pack grid, tabs and search arrive with wave 2.
 */
export function Library() {
  useTitle("Library");
  const { workspace, kind, personalId } = useWorkspace();
  const teacher = kind !== "learner";
  const addSources = `/w/${teacher ? workspace.id : personalId}/builder/new`;
  const sample = `/w/${workspace.id}/packs/sample-math-8`;
  const { load, reload } = usePackList(workspace);
  const packs = load.status === "ready" ? load.value : [];
  const isPersonal = workspace.type === "personal";
  const { user } = useAuth();
  const [getting, setGetting] = useState(false);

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
            {(teacher || workspace.type === "personal") && (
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

      {packs.length > 0 && (
        <ul className="grid gap-3 @min-[560px]/stage:grid-cols-2">
          {packs.map((pack) => (
            <li key={pack.packId}>
              <Link
                to={packBase(workspace.id, pack.packId)}
                className="block space-y-2 rounded-lg border bg-card p-4 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
              >
                <span className="block font-mono text-caption text-muted-foreground">{pack.level}</span>
                <span className="block font-display text-title-s font-semibold">{pack.title}</span>
                <span className="block text-body text-muted-foreground">
                  {pack.conceptCount} {pack.conceptCount === 1 ? "concept" : "concepts"} · {pack.questionCount} {pack.questionCount === 1 ? "question" : "questions"}
                </span>
                <OfflineTick />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {load.status === "loading" && (
        <div role="status" className="space-y-3">
          <p className="sr-only">Opening your packs…</p>
          <Skeleton className="h-28 w-full" />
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

      {load.status === "ready" && packs.length === 0 && (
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
              <Link to={teacher ? addSources : `/w/${personalId}/builder/new`}>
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
