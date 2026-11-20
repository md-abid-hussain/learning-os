import { Link } from "react-router";
import { Hammer, Library as LibraryIcon, Package, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { useTitle } from "@/lib/useTitle";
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
    </Page>
  );
}
