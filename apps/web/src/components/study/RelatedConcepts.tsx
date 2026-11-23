import { useEffect, useState } from "react";
import { Link } from "react-router";
import { getKernel } from "@/ai/runtime";
import { loadCatalog } from "@/shell/loadCatalog";
import { searchConcepts, searchConceptsLocal, type ConceptSearch } from "@/shell/conceptSearch";
import { RANKED_TEXT } from "@/study/packSearch";
import { useStudyDeps } from "@/study/useStudyDeps";
import { useWorkspace } from "@/shell/WorkspaceContext";

/**
 * Snap & Solve: the concepts in the learner's own packs that this question is about, so a stuck question leads back to the
 * lesson. Found by search in code (works offline); when the best two are close, a model puts them in order, on the device
 * first. Shows nothing when no pack matches.
 */
export function RelatedConcepts({ question }: { question: string }) {
  const { workspace } = useWorkspace();
  const deps = useStudyDeps();
  const [result, setResult] = useState<ConceptSearch | null>(null);

  useEffect(() => {
    const text = question.trim();
    if (text.length < 3) {
      setResult(null);
      return;
    }
    const abort = new AbortController();
    void (async () => {
      try {
        const catalog = await loadCatalog(workspace.id, deps);
        if (abort.signal.aborted) return;
        setResult({ hits: searchConceptsLocal(text, catalog, 3), rankedBy: "search" });
        setResult(await searchConcepts(text, catalog, { limit: 3, kernel: getKernel(), signal: abort.signal }));
      } catch {
        // No packs here, or search failed: nothing is shown.
      }
    })();
    return () => abort.abort();
    // `deps` is rebuilt as the app renders; the question and workspace are what should restart the search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question, workspace.id]);

  if (!result || result.hits.length === 0) return null;
  return (
    <section aria-label="Related concepts in your packs" className="space-y-2 rounded-lg border bg-card p-4">
      <p className="text-caption uppercase tracking-wide text-muted-foreground">Related in your packs</p>
      <ul className="space-y-1">
        {result.hits.map((hit) => (
          <li key={`${hit.pack.packId}/${hit.concept.id}`}>
            <Link to={hit.to} className="inline-flex min-h-11 items-center text-body underline underline-offset-4 hover:text-foreground">
              {hit.concept.title}
              <span className="ml-2 text-caption text-muted-foreground no-underline">{hit.pack.title}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-caption text-muted-foreground">{RANKED_TEXT[result.rankedBy][0]!.toUpperCase() + RANKED_TEXT[result.rankedBy].slice(1)}.</p>
    </section>
  );
}
