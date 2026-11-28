import { cloudDidNotAnswer } from "@/kernel/fallbackNote";
import { ArrowRight, BookmarkPlus, Headphones, Highlighter, MessageCircleQuestion } from "lucide-react";
import type { VisualEnvelope } from "@learning-os/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { StreamText } from "@/components/fx";
import { createPortal } from "react-dom";
import { ConceptNav } from "./ui/ConceptNav";
import { Segmented } from "./ui/Segmented";
import { personalKey } from "@/data/device";
import { PackDiagram } from "./ui/PackDiagram";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { ResultChip } from "@/features/route";
import { findTextRange, paintRanges } from "@/features/notes/lib/highlight";
import { fitExplanation } from "@/features/notes/lib/fit";
import { saveWithUndo, useConceptNotes, useUnitLinks } from "@/features/notes/lib/useNotes";
import { EXPLAIN_VARIANTS, VARIANT_LABEL, VARIANT_ANOTHER, type ExplainVariant } from "@/kernel/tutor/tutorPrompts";
import { explainTask } from "@/kernel/tutor/tutorTasks";
import { useAnnounceStream } from "@/kernel/live";
import { useKernelRun } from "@/kernel/useKernelRun";
import { storage } from "@/kernel/storage";
import { langAttrs } from "@/lib/language";
import { useTitle } from "@/lib/useTitle";
import { AskSheet } from "./AskSheet";
import { learnPath, listenPath, practicePath, teachBackPath } from "./lib/paths";
import { usePack } from "./PackLayout";
import { DrawThis } from "./ui/DrawThis";
import { WorkedExample } from "./ui/WorkedExample";

const LEVELS = [
  { value: "simple", label: "Simple" },
  { value: "standard", label: "Standard" },
  { value: "deep", label: "Deep" },
] as const;
type Level = (typeof LEVELS)[number]["value"];
const levelKey = () => personalKey("los.readerLevel", "level");
/** Reading counts as "explained" after this long on a concept, so opening it by mistake does not. */
export const READ_DWELL_MS = 8_000;

const savedLevel = (): Level => (LEVELS.some((l) => l.value === storage.get(levelKey())) ? (storage.get(levelKey()) as Level) : "standard");

/** The words the learner has selected inside `ref`, or "" when the selection is elsewhere. */
function useReaderSelection(ref: React.RefObject<HTMLElement | null>): string {
  const [text, setText] = useState("");
  useEffect(() => {
    const onChange = () => {
      const sel = document.getSelection();
      const inside = sel && !sel.isCollapsed && ref.current && sel.anchorNode && ref.current.contains(sel.anchorNode);
      setText(inside ? sel.toString().trim().slice(0, 1500) : "");
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [ref]);
  return text;
}

/** Where the current selection sits on screen while it is inside `ref` and non-empty, for the floating Highlight button. */
function useSelectionRect(ref: React.RefObject<HTMLElement | null>, active: boolean): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!active) return setRect(null);
    const measure = () => {
      const sel = document.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed || !ref.current?.contains(sel.anchorNode)) return setRect(null);
      setRect(sel.getRangeAt(0).getBoundingClientRect());
    };
    measure();
    document.addEventListener("selectionchange", measure);
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    return () => {
      document.removeEventListener("selectionchange", measure);
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [ref, active]);
  return rect;
}

/**
 * Learn: a concept at the learner's level straight from the pack (no AI), its diagrams and worked examples, "explain it
 * another way" on the selected words, and "ask about this". AI answers stream through the Kernel with their route chip.
 */
export function Component() {
  const { conceptId = "", packId = "" } = useParams();
  const { pack, base, record, tabSlot } = usePack();
  const [params, setParams] = useSearchParams();
  const concept = pack.concepts.find((c) => c.id === conceptId);
  useTitle(concept ? `${concept.title} · ${pack.title}` : pack.title);
  const [level, setLevel] = useState<Level>(savedLevel);
  const readerRef = useRef<HTMLDivElement>(null);
  const selected = useReaderSelection(readerRef);
  const selectionRect = useSelectionRect(readerRef, selected !== "");
  const unitLinks = useUnitLinks(packId, pack.title);
  const loadedNotes = useConceptNotes(packId, conceptId);
  const notes = useMemo(() => loadedNotes ?? [], [loadedNotes]);
  const run = useKernelRun();
  useAnnounceStream(run.state.status === "preparing" || run.state.status === "streaming", "Writing the explanation.");
  const [variant, setVariant] = useState<ExplainVariant | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const { reset } = run;

  useEffect(() => {
    if (!concept) return;
    const timer = setTimeout(() => void record({ conceptId: concept.id, type: "explained" }), READ_DWELL_MS);
    return () => clearTimeout(timer);
  }, [concept, record]);

  // A new concept or level is a new passage: drop the old explanation.
  useEffect(() => {
    reset();
    setVariant(null);
  }, [conceptId, level, reset]);

  // Saved highlights on this concept and level are painted over the reader's words. `?hl=<note>` opens the note's level and scrolls to it.
  const jumpTo = params.get("hl");
  useEffect(() => {
    if (!jumpTo) return;
    const target = notes.find((n) => n.id === jumpTo);
    if (target?.level && target.level !== level) setLevel(target.level);
  }, [jumpTo, notes, level]);
  useEffect(() => {
    const root = readerRef.current;
    if (!root) return;
    const found = notes.filter((n) => n.quote && (!n.level || n.level === level)).map((n) => ({ id: n.id, range: findTextRange(root, n.quote!) }));
    const clear = paintRanges("learn-highlight", found.flatMap((f) => (f.range ? [f.range] : [])));
    const target = jumpTo ? notes.find((n) => n.id === jumpTo) : undefined;
    const jump = jumpTo ? found.find((f) => f.id === jumpTo)?.range : null;
    // Done once the passage is shown, or when it cannot be (the note is gone, or the words changed): the level is free again.
    if (jumpTo && loadedNotes && (jump || !target || !target.level || target.level === level)) {
      jump?.startContainer.parentElement?.scrollIntoView({ block: "center" });
      setParams(
        (p) => {
          p.delete("hl");
          return p;
        },
        { replace: true },
      );
    }
    return clear;
  }, [notes, loadedNotes, level, conceptId, jumpTo, setParams]);

  const links = () => ({ ...unitLinks, packId, conceptId, conceptTitle: concept?.title, level });
  const saveText = (text: string, ranOn?: "device" | "cloud") => {
    // A very long explanation is saved as a trimmed copy (the note's Open link goes back to the whole of it) rather than refused.
    const fit = fitExplanation(text);
    void saveWithUndo({ ...links(), source: "explanation", text: fit.text, ...(ranOn ? { ranOn } : {}) }, fit.trimmed ? "Saved a trimmed copy to notes" : "Saved to notes");
  };
  const saveDrawing = (visual: VisualEnvelope) => void saveWithUndo({ ...links(), source: "explanation", text: "", visual }, "Drawing saved to notes");
  const highlight = () => {
    if (!selected) return;
    document.getSelection()?.removeAllRanges();
    void saveWithUndo({ ...links(), source: "highlight", text: "", quote: selected }, "Highlighted and saved to notes");
  };

  const explain = useCallback(
    (v: ExplainVariant) => {
      if (!concept) return;
      setVariant(v);
      void run.run(
        explainTask({
          conceptTitle: concept.title,
          variant: v,
          passage: selected || concept.explanations[level],
          context: concept.explanations[level],
          language: pack.language,
          previous: run.state.status === "done" ? run.state.text : undefined,
        }),
      );
    },
    [concept, level, pack.language, run, selected],
  );

  if (!concept) {
    return (
      <div className="flex max-w-[720px] flex-col items-start gap-4">
        <h1 className="text-h1 font-semibold">That concept is not in this unit</h1>
        <Button asChild>
          <Link to={base}>Back to the unit</Link>
        </Button>
      </div>
    );
  }

  const index = pack.concepts.findIndex((c) => c.id === concept.id);
  const next = pack.concepts[index + 1];
  const diagrams = pack.diagrams.filter((d) => d.conceptId === concept.id);
  const examples = pack.workedExamples.filter((w) => w.conceptIds.includes(concept.id));
  const prerequisites = concept.prerequisites.map((id) => pack.concepts.find((c) => c.id === id)).filter((c) => c !== undefined);
  const busy = run.state.status === "preparing" || run.state.status === "streaming";
  const pending = pack.partial?.pending ?? [];

  return (
    <div className="flex flex-col gap-6">
      {tabSlot && createPortal(<ConceptNav pack={pack} base={base} conceptId={concept.id} />, tabSlot)}

      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="Depth"
          options={LEVELS}
          value={level}
          onChange={(v) => {
            storage.set(levelKey(), v);
            setLevel(v);
          }}
        />
        <Button variant="outline" asChild>
          <Link to={listenPath(base, concept.id)}>
            <Headphones aria-hidden="true" strokeWidth={1.75} /> Listen
          </Link>
        </Button>
      </div>

      <article ref={readerRef} {...langAttrs(pack.language)} className="mx-auto flex w-full max-w-[680px] flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="text-h1 font-semibold">{concept.title}</h1>
          {(prerequisites.length > 0 || pending.length > 0) && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-2">
              {prerequisites.length > 0 && (
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  Builds on
                  {prerequisites.map((p) => (
                    <Link key={p.id} to={learnPath(base, p.id)} className="rounded-[6px] bg-surface-2 px-2 py-0.5 text-ink hover:bg-line">
                      {p.title}
                    </Link>
                  ))}
                </span>
              )}
              {pending.length > 0 && <span>{pending.length} more concepts being written</span>}
            </p>
          )}
        </header>

        <Markdown>{concept.explanations[level]}</Markdown>

        <DrawThis text={concept.explanations[level]} topic={concept.title} resetKey={`${conceptId}:${level}`} onSave={unitLinks ? saveDrawing : undefined} />

        {diagrams.map((d) => (
          <PackDiagram key={d.id} diagram={d} />
        ))}

        {examples.length > 0 && (
          <section aria-labelledby="worked-heading" className="flex flex-col gap-2.5">
            <h2 id="worked-heading" className="text-h3 font-semibold">
              Worked {examples.length === 1 ? "example" : "examples"}
            </h2>
            <div className="divide-y divide-line rounded-[12px] border border-line bg-surface">
              {examples.map((w) => (
                <div key={w.id} className="px-4 py-3">
                  <WorkedExample example={w} />
                </div>
              ))}
            </div>
          </section>
        )}

        <section aria-label="Explain it another way" className="flex flex-col gap-3 rounded-[12px] border border-line bg-surface px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-h3 font-semibold">Not clear yet?</h2>
            <span className="text-caption text-ink-2">{selected ? "Using your selection" : "Select words to aim it at just those"}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {EXPLAIN_VARIANTS.map((v) => (
              <Button key={v} variant="outline" size="sm" disabled={busy} onClick={() => explain(v)}>
                {run.state.status === "done" && variant === v ? VARIANT_ANOTHER[v] : VARIANT_LABEL[v]}
              </Button>
            ))}
          </div>
          {run.state.status === "preparing" && <p className="text-small text-ink-2">{run.state.fellBack ? cloudDidNotAnswer("Thinking") : run.state.plannedTarget === "device" ? "Thinking on this device…" : "Asking the cloud…"}</p>}
          {(run.state.status === "streaming" || run.state.status === "done") && (
            <div className="rounded-[8px] bg-surface-2 p-4">{run.state.status === "streaming" ? <StreamText text={run.state.text} /> : <Markdown>{run.state.text}</Markdown>}</div>
          )}
          {run.state.status === "failed" && <p className="text-small text-danger">That did not work. Check where answers run in the top bar, then try again.</p>}
          {run.state.status === "queued" && <p className="text-small text-ink-2">Saved for when you are online.</p>}
          {(run.state.trace || run.state.status === "done") && (
            <div className="flex flex-wrap items-center gap-2">
              {run.state.trace && <ResultChip trace={run.state.trace} />}
              {run.state.status === "done" && run.state.text && (
                <Button variant="ghost" size="sm" disabled={!unitLinks} onClick={() => saveText(run.state.text, run.state.trace?.target)}>
                  <BookmarkPlus aria-hidden="true" strokeWidth={1.75} /> Save to notes
                </Button>
              )}
            </div>
          )}
        </section>

        <footer className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <Button variant="outline" disabled={!unitLinks} onClick={() => saveText(concept.explanations[level])}>
            <BookmarkPlus aria-hidden="true" strokeWidth={1.75} /> Save to notes
          </Button>
          <Button variant="outline" onClick={() => setAskOpen(true)}>
            <MessageCircleQuestion aria-hidden="true" strokeWidth={1.75} /> Ask about this
          </Button>
          <Button variant="ghost" asChild>
            <Link to={teachBackPath(base, concept.id)}>Teach it back</Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link to={practicePath(base, concept.id)}>Practise</Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link to={`/lab?pack=${encodeURIComponent(pack.id)}&concept=${encodeURIComponent(concept.id)}&start=1`}>Lab</Link>
          </Button>
          <div className="ml-auto min-w-0">
            {next ? (
              <Button asChild className="max-w-full">
                <Link to={learnPath(base, next.id)}>
                  <span className="truncate">Next: {next.title}</span> <ArrowRight aria-hidden="true" strokeWidth={1.75} />
                </Link>
              </Button>
            ) : pending.length > 0 ? (
              <span className="text-small text-ink-2">Next: {pending[0]!.title}, being written</span>
            ) : null}
          </div>
        </footer>
      </article>

      {selected && selectionRect && (
        <div className="fixed z-40 -translate-x-1/2" style={{ top: Math.max(8, selectionRect.top - 44), left: selectionRect.left + selectionRect.width / 2 }}>
          <Button size="sm" className="shadow-float" disabled={!unitLinks} onMouseDown={(e) => e.preventDefault()} onClick={highlight}>
            <Highlighter aria-hidden="true" strokeWidth={1.75} /> Highlight
          </Button>
        </div>
      )}

      <AskSheet open={askOpen} onOpenChange={setAskOpen} conceptTitle={concept.title} passage={selected || concept.explanations[level]} context={concept.explanations[level]} language={pack.language} />
    </div>
  );
}
