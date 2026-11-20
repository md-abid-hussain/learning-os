import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { Check, Plus, X } from "lucide-react";
import type { Concept, Pack } from "@learning-os/schema";
import { Button } from "@/components/ui/button";
import { useTitle } from "@/lib/useTitle";
import { diagramCheckId } from "@/builder/checks";
import { EditableText } from "@/builder/EditableText";
import { itemPath, reviewPath } from "@/builder/paths";
import { useDraft } from "@/builder/useDraft";
import { useWorkspace } from "@/shell/WorkspaceContext";

const LEVELS = ["simple", "standard", "deep"] as const;
const TABS = ["concept", "questions", "diagram", "examples"] as const;
type Tab = (typeof TABS)[number];

/** Does `from` need `target`, directly or through other concepts? Adding such a prerequisite would make a loop. */
export function dependsOn(pack: Pack, from: string, target: string, seen = new Set<string>()): boolean {
  if (from === target) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return (pack.concepts.find((c) => c.id === from)?.prerequisites ?? []).some((p) => dependsOn(pack, p, target, seen));
}

/** Concept editor (S2.3): summary, the explanation at three levels, prerequisites, source; the concept's questions, diagram and worked examples. */
export function ConceptEditor() {
  const { itemId = "" } = useParams();
  const draft = useDraft();
  const { workspace } = useWorkspace();
  const { pack } = draft;
  const concept = pack.concepts.find((c) => c.id === itemId);
  const [level, setLevel] = useState<(typeof LEVELS)[number]>("standard");
  const [tab, setTab] = useState<Tab>("concept");
  useTitle(concept ? `${concept.title} · Review` : "Review");
  if (!concept) return <Navigate replace to={reviewPath(workspace.id, pack.id)} />;

  const questions = pack.questions.filter((q) => q.conceptIds.includes(concept.id));
  const examples = pack.workedExamples.filter((w) => w.conceptIds.includes(concept.id));
  const diagram = pack.diagrams.find((d) => d.conceptId === concept.id);
  const diagramCheck = draft.checks.find((c) => c.id === diagramCheckId(concept.id));
  const patch = (change: Partial<Concept>) => draft.edit((p) => ({ ...p, concepts: p.concepts.map((c) => (c.id === concept.id ? { ...c, ...change } : c)) }), concept.id);
  const reviewed = !draft.edited.has(concept.id) && !draft.checks.some((c) => c.conceptId === concept.id);
  const addable = pack.concepts.filter((c) => c.id !== concept.id && !concept.prerequisites.includes(c.id) && !dependsOn(pack, c.id, concept.id));

  return (
    <div className="space-y-5" key={concept.id}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-caption uppercase tracking-wide text-muted-foreground">
            {draft.readOnly ? "Published" : "Draft"} · version {draft.version}
          </p>
          <h1 tabIndex={-1} className="font-display text-title-l font-semibold outline-none">
            {concept.title}
          </h1>
        </div>
        <Button variant="outline" size="sm" onClick={() => draft.markReviewed(concept.id)} aria-pressed={reviewed} disabled={draft.readOnly || reviewed} className="pointer-coarse:h-11">
          <Check aria-hidden />
          {reviewed ? "Reviewed" : "Mark reviewed"}
        </Button>
      </div>

      <div role="tablist" aria-label="Concept sections" className="flex flex-wrap gap-1 border-b">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            id={`tab-${t}`}
            aria-selected={tab === t}
            aria-controls="concept-panel"
            tabIndex={tab === t ? 0 : -1}
            onClick={() => setTab(t)}
            onKeyDown={(e) => {
              const at = TABS.indexOf(tab);
              const next = e.key === "ArrowRight" ? TABS[(at + 1) % TABS.length] : e.key === "ArrowLeft" ? TABS[(at + TABS.length - 1) % TABS.length] : e.key === "Home" ? TABS[0] : e.key === "End" ? TABS.at(-1) : undefined;
              if (next) {
                e.preventDefault();
                setTab(next);
                document.getElementById(`tab-${next}`)?.focus();
              }
            }}
            className="border-b-2 border-transparent px-3 py-2 text-body outline-none focus-visible:ring-2 focus-visible:ring-ring aria-selected:border-primary aria-selected:font-semibold pointer-coarse:min-h-11"
          >
            {t === "concept" ? "Concept" : t === "questions" ? `Questions ${questions.length}` : t === "diagram" ? "Diagram" : `Worked examples ${examples.length}`}
          </button>
        ))}
      </div>

      <div id="concept-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="space-y-5">
        {tab === "concept" && (
          <>
            <EditableText label="One-line summary" value={concept.summary} onCommit={(summary) => patch({ summary })} disabled={draft.readOnly} />
            <fieldset className="space-y-2">
              <legend className="text-body font-medium">Explanation</legend>
              <div role="radiogroup" aria-label="Level" className="inline-flex rounded-lg border p-0.5">
                {LEVELS.map((l) => (
                  <button
                    key={l}
                    role="radio"
                    aria-checked={level === l}
                    aria-label={`${l[0]!.toUpperCase()}${l.slice(1)} explanation`}
                    tabIndex={level === l ? 0 : -1}
                    onClick={() => setLevel(l)}
                    onKeyDown={(e) => {
                      const at = LEVELS.indexOf(level);
                      const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? LEVELS[(at + 1) % 3] : e.key === "ArrowLeft" || e.key === "ArrowUp" ? LEVELS[(at + 2) % 3] : undefined;
                      if (next) {
                        e.preventDefault();
                        setLevel(next);
                        (e.currentTarget.parentElement?.querySelector(`[aria-label^="${next[0]!.toUpperCase()}"]`) as HTMLElement | null)?.focus();
                      }
                    }}
                    className="rounded-md px-3 py-1 text-body outline-none focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-accent aria-checked:font-semibold aria-checked:outline aria-checked:outline-1 pointer-coarse:min-h-11"
                  >
                    {l[0]!.toUpperCase()}
                    {l.slice(1)}
                  </button>
                ))}
              </div>
              <EditableText key={level} label={`${level[0]!.toUpperCase()}${level.slice(1)} explanation (Markdown and $maths$ are supported)`} value={concept.explanations[level]} multiline rows={8} disabled={draft.readOnly} onCommit={(text) => patch({ explanations: { ...concept.explanations, [level]: text } })} />
            </fieldset>

            <section aria-labelledby="builds-on" className="space-y-2">
              <h2 id="builds-on" className="text-body font-medium">
                Builds on
              </h2>
              <ul className="flex flex-wrap items-center gap-2">
                {concept.prerequisites.map((id) => (
                  <li key={id} className="inline-flex items-center gap-1 rounded-full border px-2 py-1 text-body">
                    {pack.concepts.find((c) => c.id === id)?.title ?? id}
                    {!draft.readOnly && (
                      <button aria-label={`Remove ${pack.concepts.find((c) => c.id === id)?.title ?? id}`} onClick={() => patch({ prerequisites: concept.prerequisites.filter((p) => p !== id) })} className="rounded outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-8">
                        <X aria-hidden className="size-3.5" />
                      </button>
                    )}
                  </li>
                ))}
                {concept.prerequisites.length === 0 && <li className="text-body text-muted-foreground">Nothing yet.</li>}
              </ul>
              {!draft.readOnly && addable.length > 0 && (
                <div className="flex items-center gap-2">
                  <label htmlFor="add-prereq" className="sr-only">
                    Add a prerequisite
                  </label>
                  <select
                    id="add-prereq"
                    value=""
                    onChange={(e) => e.target.value && patch({ prerequisites: [...concept.prerequisites, e.target.value] })}
                    className="h-9 rounded-md border bg-transparent px-2 text-body pointer-coarse:h-11"
                  >
                    <option value="">Add…</option>
                    {addable.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                  <Plus aria-hidden className="size-4 text-muted-foreground" />
                </div>
              )}
            </section>

            {concept.sourceRefs.length > 0 && (
              <section aria-labelledby="source-h" className="space-y-1">
                <h2 id="source-h" className="text-body font-medium">
                  Source
                </h2>
                <p className="text-body text-muted-foreground">{concept.sourceRefs.map((r) => (r.page ? `${r.sourceId}, p. ${r.page}` : r.sourceId)).join(" · ")}</p>
              </section>
            )}
          </>
        )}

        {tab === "questions" && (
          <ul className="divide-y rounded-lg border bg-card">
            {questions.map((q) => (
              <li key={q.id}>
                <Link to={itemPath(workspace.id, pack.id, { type: "question", id: q.id })} className="block p-3 text-body outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">
                  <span className="mr-2 font-mono text-caption text-muted-foreground">{q.type}</span>
                  {q.stem}
                </Link>
              </li>
            ))}
            {questions.length === 0 && <li className="p-3 text-body text-muted-foreground">This concept has no questions.</li>}
          </ul>
        )}

        {tab === "diagram" && (
          <div className="space-y-3">
            {diagram ? (
              <Link to={itemPath(workspace.id, pack.id, { type: "diagram", id: diagram.id })} className="underline">
                Open this concept's diagram
              </Link>
            ) : (
              <p className="text-body text-muted-foreground">This concept has no diagram. The explanation still has everything a learner needs.</p>
            )}
            {diagramCheck && !draft.readOnly && (
              <Button variant="outline" onClick={() => draft.resolve(diagramCheck.id)} className="pointer-coarse:h-11">
                Leave the diagram out
              </Button>
            )}
          </div>
        )}

        {tab === "examples" && (
          <div className="space-y-4">
            {examples.map((w) => (
              <div key={w.id} className="space-y-3 rounded-lg border p-3">
                <EditableText label="Problem" value={w.problem} multiline disabled={draft.readOnly} onCommit={(problem) => draft.edit((p) => ({ ...p, workedExamples: p.workedExamples.map((x) => (x.id === w.id ? { ...x, problem } : x)) }), concept.id)} />
                <EditableText label="Steps (one per line)" value={w.steps.join("\n")} multiline rows={5} disabled={draft.readOnly} onCommit={(text) => draft.edit((p) => ({ ...p, workedExamples: p.workedExamples.map((x) => (x.id === w.id ? { ...x, steps: text.split("\n").map((s) => s.trim()).filter(Boolean) } : x)) }), concept.id)} />
              </div>
            ))}
            {examples.length === 0 && <p className="text-body text-muted-foreground">This concept has no worked examples.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
