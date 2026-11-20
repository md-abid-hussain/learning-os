import { Link } from "react-router";
import { useTitle } from "@/lib/useTitle";
import { itemPath } from "@/builder/paths";
import { useDraft } from "@/builder/useDraft";
import { useWorkspace } from "@/shell/WorkspaceContext";

/** "All questions" (Whole pack in the outline): every question, grouped by concept, each opening its editor. */
export function QuestionsList() {
  const { pack } = useDraft();
  const { workspace } = useWorkspace();
  useTitle(`Questions · ${pack.title}`);
  return (
    <div className="space-y-5">
      <h1 tabIndex={-1} className="font-display text-title-l font-semibold outline-none">
        All questions ({pack.questions.length})
      </h1>
      {pack.concepts.map((concept) => {
        const questions = pack.questions.filter((q) => q.conceptIds[0] === concept.id);
        if (questions.length === 0) return null;
        return (
          <section key={concept.id} aria-label={concept.title} className="space-y-2">
            <h2 className="text-body font-semibold">{concept.title}</h2>
            <ul className="divide-y rounded-lg border bg-card">
              {questions.map((q, i) => (
                <li key={q.id}>
                  <Link to={itemPath(workspace.id, pack.id, { type: "question", id: q.id })} className="block p-3 text-body outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">
                    <span className="mr-2 font-mono text-caption text-muted-foreground">Q{i + 1} · {q.type}</span>
                    {q.stem}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
