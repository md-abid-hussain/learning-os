import { Link } from "react-router";
import { MasteryMeter } from "@/components/study/MasteryMeter";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useTitle } from "@/lib/useTitle";
import { reviewPath } from "@/builder/paths";
import { useLoad } from "@/workspace/useLoad";
import { useGroup } from "@/workspace/useGroup";
import { loadTeacherHome, type HomeModel } from "@/workspace/teacherHome";
import { Page, PageHead } from "../Page";

/** Teacher home (S4.1): what needs a teacher, how each batch did, and what is coming up. Counts come from progress summaries, test queues and local drafts. */
export function TeacherHome() {
  useTitle("Home");
  const { db, workspace } = useGroup();
  const home = useLoad(() => (db ? loadTeacherHome(db, workspace.id) : Promise.resolve(null)), `home:${workspace.id}`);
  const date = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  const model = home.load.status === "ready" ? home.load.value : undefined;

  return (
    <Page width="wide">
      <PageHead title="Home" sub={date} />
      {home.load.status === "loading" && (
        <div role="status" className="space-y-4">
          <p className="sr-only">Opening home…</p>
          <div className="grid gap-4 @min-[880px]/stage:grid-cols-3">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
          <Skeleton className="h-40" />
        </div>
      )}
      {home.load.status === "error" && <p role="alert">The batches couldn't be read. Reload the page to try again.</p>}
      {model && model.batches.length === 0 && (
        <Empty className="rounded-lg border bg-card">
          <EmptyHeader>
            <EmptyTitle>No batches yet</EmptyTitle>
            <EmptyDescription>Create a batch and share its invite link. Your batches' progress shows up here.</EmptyDescription>
          </EmptyHeader>
          <Button asChild className="pointer-coarse:h-11">
            <Link to={`/w/${workspace.id}/batches`}>Go to Batches</Link>
          </Button>
        </Empty>
      )}
      {model && model.batches.length > 0 && <HomeBody workspaceId={workspace.id} model={model} />}
    </Page>
  );
}

function HomeBody({ workspaceId, model }: { workspaceId: string; model: HomeModel }) {
  const cards = [
    model.needs && { overline: "Needs you", title: `${model.needs.count} ${model.needs.count === 1 ? "mark" : "marks"} to confirm`, text: "Provisional marks on written test answers", to: `/w/${workspaceId}/tests/${model.needs.testId}/review` },
    model.weak && { overline: "Weak spot", title: model.weak.title, text: `${model.weak.batchName} · ${model.weak.below} of ${model.weak.total} below Practising`, to: `/w/${workspaceId}/insights?batch=${model.weak.batchId}&pack=${model.weak.packId}` },
    model.built && {
      overline: "Built",
      title: model.built.title,
      text: model.built.reviewCount > 0 ? `${model.built.reviewCount} ${model.built.reviewCount === 1 ? "thing" : "things"} to review before publishing` : "Ready to review before publishing",
      to: reviewPath(workspaceId, model.built.packId),
    },
  ].filter((card): card is { overline: string; title: string; text: string; to: string } => Boolean(card));

  return (
    <div className="space-y-4">
      {cards.length > 0 && (
        <div className="grid gap-4 @min-[560px]/stage:grid-cols-2 @min-[880px]/stage:grid-cols-3">
          {cards.map((card) => (
            <Link key={card.overline} to={card.to} className="block space-y-1 rounded-lg border bg-card p-4 pointer-coarse:min-h-11">
              <p className="text-caption font-medium uppercase tracking-wide text-muted-foreground">{card.overline}</p>
              <p className="font-display text-title-s font-semibold">{card.title}</p>
              <p className="text-body text-muted-foreground">{card.text}</p>
            </Link>
          ))}
        </div>
      )}
      <div className="grid gap-4 @min-[560px]/stage:grid-cols-2">
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-title-s font-semibold">This week</h2>
            <Link to={`/w/${workspaceId}/insights`} className="text-body text-primary underline-offset-4 hover:underline pointer-coarse:py-3">
              Insights
            </Link>
          </div>
          <ul className="divide-y">
            {model.batches.map((batch) => (
              <li key={batch.id} className="space-y-1 py-2">
                <Link to={`/w/${workspaceId}/insights?batch=${batch.id}`} className="font-medium underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
                  {batch.name}
                </Link>
                {batch.active !== null && batch.total !== null && <p className="text-caption text-muted-foreground">{batch.active} of {batch.total} active</p>}
                {batch.level !== null && <MasteryMeter level={batch.level} compact of={batch.name} />}
              </li>
            ))}
          </ul>
        </section>
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-title-s font-semibold">Coming up</h2>
            <Link to={`/w/${workspaceId}/tests`} className="text-body text-primary underline-offset-4 hover:underline pointer-coarse:py-3">
              Tests
            </Link>
          </div>
          {model.upcoming.length === 0 ? (
            <p className="text-body text-muted-foreground">No tests are scheduled.</p>
          ) : (
            <ul className="divide-y">
              {model.upcoming.map((test) => (
                <li key={test.id} className="py-2">
                  <Link to={`/w/${workspaceId}/tests/${test.id}/review`} className="font-medium underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
                    {test.title}
                  </Link>
                  <p className="text-caption text-muted-foreground">{test.meta}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
