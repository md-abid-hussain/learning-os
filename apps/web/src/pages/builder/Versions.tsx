import { useEffect, useState } from "react";
import { Link } from "react-router";
import { CheckCircle2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getServices } from "@/firebase";
import { useTitle } from "@/lib/useTitle";
import { itemPath, reviewPath } from "@/builder/paths";
import { useDraft } from "@/builder/useDraft";
import { loadPackHistory, type PackHistory } from "@/packs/versions";
import { useWorkspace } from "@/shell/WorkspaceContext";

type Load = { status: "loading" } | { status: "ready"; history: PackHistory | null } | { status: "offline" };

/** Versions: what is published (from the server), and the draft that would be the next version (on this device). */
export function Versions() {
  const draft = useDraft();
  const { workspace } = useWorkspace();
  const { pack } = draft;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  useTitle(`Versions · ${pack.title}`);

  useEffect(() => {
    let alive = true;
    const services = getServices();
    if (!services) {
      setLoad({ status: "offline" });
      return;
    }
    loadPackHistory(services.db, workspace.id, pack.id).then(
      (history) => alive && setLoad({ status: "ready", history }),
      () => alive && setLoad({ status: "offline" }),
    );
    return () => {
      alive = false;
    };
  }, [workspace.id, pack.id]);

  const history = load.status === "ready" ? load.history : null;
  const current = history?.currentVersion ?? 0;
  const firstConcept = pack.concepts[0]!;

  return (
    <div className="space-y-5">
      <h1 tabIndex={-1} className="font-display text-title-l font-semibold outline-none">
        Versions
      </h1>

      {load.status === "loading" && (
        <div role="status">
          <p className="sr-only">Loading versions…</p>
          <Skeleton className="h-24 w-full" />
        </div>
      )}
      {load.status === "offline" && (
        <Alert variant="neutral" role="status">
          <AlertTitle>The version list needs the internet</AlertTitle>
          <AlertDescription className="text-foreground">Your draft is saved on this device. Try again when you're back online.</AlertDescription>
        </Alert>
      )}

      {current > 0 && (
        <section aria-labelledby="published-h" className="space-y-2 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="published-h" className="font-display text-title-s font-semibold">
              Version {current} is published
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border bg-success-soft px-2 py-0.5 text-caption text-success">
              <CheckCircle2 aria-hidden className="size-3" />
              Published
            </span>
          </div>
          <p className="text-body text-muted-foreground">Learners get it on their next sync.</p>
          {draft.version === current && draft.readOnly && (
            <Button size="sm" variant="outline" onClick={() => void draft.editAsNextVersion()} className="pointer-coarse:h-11">
              Edit as version {current + 1}
            </Button>
          )}
        </section>
      )}

      <ul className="divide-y rounded-lg border bg-card" aria-label="Version history">
        {draft.version > current && (
          <li className="flex flex-wrap items-center justify-between gap-2 p-3">
            <div>
              <p className="text-body font-medium">v{draft.version}</p>
              <p className="text-caption text-muted-foreground">Draft · on this device{draft.edited.size > 0 ? ` · ${draft.edited.size} ${draft.edited.size === 1 ? "concept" : "concepts"} edited` : ""}</p>
            </div>
            <Button asChild size="sm" variant="outline" className="pointer-coarse:h-11">
              <Link to={itemPath(workspace.id, pack.id, { type: "concept", id: firstConcept.id })}>Review</Link>
            </Button>
          </li>
        )}
        {history?.versions.map((v) => (
          <li key={v.version} className="p-3">
            <p className="text-body font-medium">v{v.version}</p>
            <p className="text-caption text-muted-foreground">
              {v.status === "retired" ? "Retired" : "Published"}
              {v.publishedAt ? ` ${v.publishedAt.toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : ""} · {v.conceptCount} concepts · {v.questionCount} questions
            </p>
          </li>
        ))}
        {!history?.versions.length && draft.version <= current && <li className="p-3 text-body text-muted-foreground">No versions yet.</li>}
      </ul>
      <p className="text-caption text-muted-foreground">
        <Link to={reviewPath(workspace.id, pack.id)} className="underline">
          Back to review
        </Link>
      </p>
    </div>
  );
}
