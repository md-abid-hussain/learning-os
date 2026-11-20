import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import type { Diagram as DiagramData } from "@learning-os/schema";
import { Diagram } from "@/components/Diagram";
import { RunBadge } from "@/components/ai/RunBadge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { sanitizeSvg } from "@/lib/sanitizeSvg";
import { useTitle } from "@/lib/useTitle";
import { EditableText } from "@/builder/EditableText";
import { itemPath, reviewPath } from "@/builder/paths";
import { useDraft } from "@/builder/useDraft";
import { useWorkspace } from "@/shell/WorkspaceContext";

/** Can this code be drawn? An SVG must survive the sanitiser; Mermaid and image sources only need to exist. */
export const drawable = (format: DiagramData["format"], code: string): boolean => code.trim() !== "" && (format !== "svg" || sanitizeSvg(code) !== "");

/** Diagram editor (S2.5): the drawing (cleaned before it is shown), its description, its code, and removing it. */
export function DiagramEditor() {
  const { itemId = "" } = useParams();
  const draft = useDraft();
  const { workspace } = useWorkspace();
  const navigate = useNavigate();
  const { pack } = draft;
  const diagram = pack.diagrams.find((d) => d.id === itemId);
  const concept = pack.concepts.find((c) => c.id === diagram?.conceptId);
  const [code, setCode] = useState(diagram?.content ?? "");
  const [codeError, setCodeError] = useState(false);
  useTitle(concept ? `${concept.title} · Diagram` : "Review");
  if (!diagram || !concept) return <Navigate replace to={reviewPath(workspace.id, pack.id)} />;
  const ro = draft.readOnly;

  const patch = (change: Partial<DiagramData>) => draft.edit((p) => ({ ...p, diagrams: p.diagrams.map((d) => (d.id === diagram.id ? { ...d, ...change } : d)) }), concept.id);

  function onCode(next: string) {
    setCode(next);
    // The preview keeps the last drawing that could be drawn; a bad edit is said, never shown or saved.
    if (!drawable(diagram!.format, next)) return setCodeError(true);
    setCodeError(false);
    patch({ content: next });
  }

  function remove() {
    const removed = diagram!;
    const result = draft.edit((p) => ({ ...p, diagrams: p.diagrams.filter((d) => d.id !== removed.id) }), concept!.id);
    if (!result.ok) return toast(result.message);
    navigate(itemPath(workspace.id, pack.id, { type: "concept", id: concept!.id }));
    toast("Diagram removed", { action: { label: "Undo", onClick: () => draft.edit((p) => ({ ...p, diagrams: [...p.diagrams, removed] }), concept!.id) }, duration: 10_000 });
  }

  return (
    <div className="space-y-5" key={diagram.id}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-caption uppercase tracking-wide text-muted-foreground">
            {ro ? "Published" : "Draft"} · version {draft.version}
          </p>
          <h1 tabIndex={-1} className="font-display text-title-l font-semibold outline-none">
            {concept.title} · Diagram
          </h1>
        </div>
        <Button variant="ghost" size="sm" onClick={remove} disabled={ro} className="pointer-coarse:h-11">
          <Trash2 aria-hidden />
          Remove diagram
        </Button>
      </div>

      <div className="grid gap-4 @min-[560px]/review:grid-cols-2">
        <div className="space-y-2">
          <Diagram diagram={diagram} />
          <p className="flex items-center gap-2 text-caption text-muted-foreground">
            Drawn by the cloud as line art <RunBadge target="cloud" />
          </p>
        </div>
        <div className="space-y-4">
          <EditableText label="Description for screen readers" hint="Required. Learners can switch the diagram to this text." value={diagram.alt} multiline rows={4} disabled={ro} onCommit={(alt) => patch({ alt })} />
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-body font-medium pointer-coarse:min-h-11">Edit as code</summary>
            <div className="mt-3 space-y-2">
              <label htmlFor="diagram-code" className="sr-only">
                Diagram code
              </label>
              <Textarea id="diagram-code" value={code} onChange={(e) => onCode(e.target.value)} disabled={ro} rows={10} spellCheck={false} aria-invalid={codeError || undefined} aria-describedby={codeError ? "diagram-code-error" : undefined} className="font-mono text-caption" />
              {codeError && (
                <p id="diagram-code-error" role="alert" className="text-caption text-destructive">
                  This code can't be drawn. Undo your last change or redraw.
                </p>
              )}
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
