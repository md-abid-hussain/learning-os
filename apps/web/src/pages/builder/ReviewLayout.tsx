import { Link, NavLink, Navigate, Outlet, useNavigate, useParams, useSearchParams } from "react-router";
import { CircleCheck, Pencil, TriangleAlert } from "lucide-react";
import { RunBadge } from "@/components/ai/RunBadge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTitle } from "@/lib/useTitle";
import { conceptStatus } from "@/builder/checks";
import { itemPath, reviewPath, versionsPath } from "@/builder/paths";
import { DraftProvider, useDraft } from "@/builder/useDraft";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { Page } from "../Page";
import { PublishDialog } from "./PublishDialog";

/** The review screens' frame (S2.3 to S2.6): the pack outline, the editor in the middle, the Checks panel and Publish. */
export function ReviewLayout() {
  const { packId = "" } = useParams();
  const { workspace } = useWorkspace();
  return (
    <DraftProvider
      workspaceId={workspace.id}
      packId={packId}
      fallback={(state) =>
        state === "loading" ? (
          <Page width="wide">
            <div role="status" className="space-y-3">
              <p className="sr-only">Opening the draft…</p>
              <Skeleton className="h-8 w-1/2" />
              <Skeleton className="h-64 w-full" />
            </div>
          </Page>
        ) : (
          <Page>
            <Alert variant="neutral" role="status">
              <AlertTitle>That pack isn't on this device</AlertTitle>
              <AlertDescription className="text-foreground">
                Drafts are kept in the browser that built them. <Link to={`/w/${workspace.id}/library`} className="underline">Back to the Library</Link>
              </AlertDescription>
            </Alert>
          </Page>
        )
      }
    >
      {() => <Frame />}
    </DraftProvider>
  );
}

function Frame() {
  const draft = useDraft();
  const { workspace } = useWorkspace();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { pack } = draft;
  useTitle(`Review ${pack.title}`);
  const closePublish = () => setParams((p) => (p.delete("publish"), p), { replace: true });

  return (
    <Page width="wide" className="@container/review">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>Pack Builder</BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>{pack.title}</BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Review</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      {draft.readOnly && (
        <Alert variant="info" role="status">
          <AlertTitle>{draft.origin === "sample" ? "The sample pack can't be edited" : `Version ${draft.version} is published, so it can't be edited`}</AlertTitle>
          <AlertDescription className="space-y-2 text-foreground">
            <p>To change something, start version {draft.version + 1}. It begins as a copy, and learners' progress carries over.</p>
            <Button size="sm" onClick={() => void draft.editAsNextVersion()} className="pointer-coarse:h-11">
              Edit as version {draft.version + 1}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 @min-[900px]/review:grid-cols-[220px_minmax(0,1fr)_260px]">
        <Outline />
        <main className="min-w-0 space-y-4" aria-label="Editor">
          <Outlet />
        </main>
        <ChecksPanel onPublish={() => setParams({ publish: "1" })} />
      </div>

      <PublishDialog
        open={params.get("publish") === "1"}
        onClose={closePublish}
        onPublished={() => {
          navigate(versionsPath(workspace.id, pack.id));
        }}
      />
    </Page>
  );
}

const ROW = "flex items-start gap-2 rounded-md px-2 py-2 text-body outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-accent aria-[current=page]:font-semibold aria-[current=page]:outline aria-[current=page]:outline-1 pointer-coarse:min-h-11";

function Outline() {
  const draft = useDraft();
  const { workspace } = useWorkspace();
  const { pack } = draft;
  const list = (
    <nav aria-label="Pack outline" className="space-y-1">
      <p className="px-2 text-caption uppercase tracking-wide text-muted-foreground">
        Outline · {pack.concepts.length} {pack.concepts.length === 1 ? "concept" : "concepts"}
      </p>
      <ul>
        {pack.concepts.map((concept) => {
          const status = conceptStatus(concept.id, draft.checks, draft.edited);
          return (
            <li key={concept.id}>
              <NavLink to={itemPath(workspace.id, pack.id, { type: "concept", id: concept.id })} className={ROW}>
                {({ isActive }) => (
                  <span className="flex items-start gap-2" data-active={isActive || undefined}>
                    {status === "review" ? <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" /> : status === "edited" ? <Pencil aria-hidden className="mt-0.5 size-4 shrink-0" /> : <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />}
                    <span className="min-w-0 break-words">
                      {concept.title}
                      {status !== "ok" && <span className="block text-caption font-normal text-muted-foreground">{status === "review" ? "Needs review" : "Edited"}</span>}
                    </span>
                  </span>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
      <p className="px-2 pt-3 text-caption uppercase tracking-wide text-muted-foreground">Whole pack</p>
      <ul>
        <li>
          <NavLink to={`${reviewPath(workspace.id, pack.id)}/questions`} className={ROW}>
            All questions ({pack.questions.length})
          </NavLink>
        </li>
        <li>
          <NavLink to={versionsPath(workspace.id, pack.id)} className={ROW}>
            Versions
          </NavLink>
        </li>
      </ul>
    </nav>
  );
  return (
    <div>
      <details className="@min-[900px]/review:hidden">
        <summary className="cursor-pointer rounded-md border px-3 py-2 text-body font-medium pointer-coarse:min-h-11">Outline</summary>
        <div className="mt-2">{list}</div>
      </details>
      <div className="hidden @min-[900px]/review:block">{list}</div>
    </div>
  );
}

function ChecksPanel({ onPublish }: { onPublish(): void }) {
  const draft = useDraft();
  const { workspace } = useWorkspace();
  const { pack, checks } = draft;
  const diagramCount = pack.diagrams.length;
  const open = checks.length;
  return (
    <aside aria-labelledby="checks-h" className="space-y-3">
      <h2 id="checks-h" className="font-display text-title-s font-semibold">
        Checks
      </h2>
      {open > 0 ? (
        <Alert variant="warning" role="status">
          <TriangleAlert aria-hidden />
          <AlertTitle>
            {open} {open === 1 ? "thing needs" : "things need"} your review
          </AlertTitle>
          <AlertDescription className="text-foreground">Resolve {open === 1 ? "it" : "them"} to publish.</AlertDescription>
        </Alert>
      ) : (
        <Alert variant="info" role="status">
          <CircleCheck aria-hidden />
          <AlertTitle>Ready to publish</AlertTitle>
          <AlertDescription className="text-foreground">Every flagged item is settled.</AlertDescription>
        </Alert>
      )}
      <ul className="space-y-2">
        {checks.map((check) => (
          <li key={check.id}>
            <Link to={itemPath(workspace.id, pack.id, check.to)} className="block rounded-md border p-2 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">
              <span className="block text-body font-medium">{check.title}</span>
              <span className="block text-caption text-muted-foreground">{check.detail}</span>
            </Link>
          </li>
        ))}
      </ul>
      <dl className="space-y-1 text-body">
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Concepts</dt>
          <dd>{pack.concepts.length}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Questions</dt>
          <dd>{pack.questions.length}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Diagrams</dt>
          <dd>{diagramCount}</dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted-foreground">Built</dt>
          <dd className="flex items-center gap-1">
            <RunBadge target={pack.builtOn === "device" ? "device" : "cloud"} />
            <span className="text-caption text-muted-foreground">once</span>
          </dd>
        </div>
      </dl>
      <Button onClick={onPublish} disabled={draft.readOnly} className="w-full pointer-coarse:h-11">
        Publish…
      </Button>
    </aside>
  );
}

/** `/review` with no item: the first concept that needs a look, else the first concept. */
export function ReviewIndex() {
  const draft = useDraft();
  const { workspace } = useWorkspace();
  const first = draft.checks[0]?.to ?? { type: "concept" as const, id: draft.pack.concepts[0]!.id };
  return <Navigate replace to={itemPath(workspace.id, draft.pack.id, first.type === "concept" ? first : { type: "concept", id: draft.checks[0]!.conceptId })} />;
}
