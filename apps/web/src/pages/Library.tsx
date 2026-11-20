import { Link } from "react-router";
import { Hammer, Library as LibraryIcon, Package, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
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
  const { load } = usePackList(workspace.id);
  const packs = load.status === "ready" ? load.value : [];

  return (
    <Page width="wide">
      <PageHead
        title="Library"
        sub={teacher ? `Packs in ${workspace.name}` : `Packs from ${workspace.name}`}
        action={
          teacher || workspace.type === "personal" ? (
            <Button asChild variant={teacher ? "default" : "secondary"} className="pointer-coarse:h-11">
              <Link to={addSources}>
                <Plus aria-hidden />
                Add sources
              </Link>
            </Button>
          ) : undefined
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

      {packs.length === 0 && (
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
            <Button asChild variant="ghost" className="pointer-coarse:h-11">
              <Link to={sample}>
                <Package aria-hidden />
                {teacher ? "Open a sample pack" : "Open the sample chapter"}
              </Link>
            </Button>
          </div>
        </EmptyContent>
      </Empty>
      )}
    </Page>
  );
}
