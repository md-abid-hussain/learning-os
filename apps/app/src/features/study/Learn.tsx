import { cloudDidNotAnswer } from "@/kernel/fallbackNote";
import { ArrowLeft, ArrowRight, BookmarkPlus, Highlighter, MessageCircleQuestion } from "lucide-react";
import type { VisualEnvelope } from "@learning-os/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Reveal, ShimmerLines, StreamText } from "@/components/fx";
import { personalKey } from "@/data/device";
import { PackDiagram } from "./ui/PackDiagram";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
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
import { cn } from "@/lib/utils";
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
  const { pack, base, record } = usePack();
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
        <h1 className="font-serif text-h2">That concept is not in this unit</h1>
        <Button asChild>
          <Link to={base}>Back to the unit</Link>
        </Button>
      </div>
    );
  }

  const index = pack.concepts.findIndex((c) => c.id === concept.id);
  const previous = pack.concepts[index - 1];
  const next = pack.concepts[index + 1];
  const diagrams = pack.diagrams.filter((d) => d.conceptId === concept.id);
  const examples = pack.workedExamples.filter((w) => w.conceptIds.includes(concept.id));
  const prerequisites = concept.prerequisites.map((id) => pack.concepts.find((c) => c.id === id)).filter((c) => c !== undefined);
  const busy = run.state.status === "preparing" || run.state.status === "streaming";

  return (
    <div className="touch-44 flex flex-col gap-6">
      <div ref={readerRef} {...langAttrs(pack.language)} className="flex max-w-[720px] flex-col gap-6">
        <Reveal as="header" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 text-small text-ink-2">
            <span>
              Concept {index + 1} of {pack.concepts.length}
              {pack.partial && pack.partial.pending.length > 0 ? ` ready · ${pack.partial.pending.length} more being written` : ""}
            </span>
            {prerequisites.length > 0 && (
              <span className="inline-flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
                <span aria-hidden="true" className="max-sm:hidden">·</span> Builds on
                {prerequisites.map((p) => (
                  <Link key={p.id} to={learnPath(base, p.id)} className="rounded-full bg-surface-2 px-2.5 py-0.5 hover:bg-line">
                    {p.title}
                  </Link>
                ))}
              </span>
            )}
          </div>
          <h1 className="font-serif text-h2 sm:text-h1">{concept.title}</h1>
          <div className="flex flex-wrap items-center gap-1.5">
          <div role="radiogroup" aria-label="Reading level" className="flex gap-1.5">
            {LEVELS.map((l) => (
              <button
                key={l.value}
                type="button"
                role="radio"
                aria-checked={level === l.value}
                onClick={() => {
                  storage.set(levelKey(), l.value);
                  setLevel(l.value);
                }}
                className={cn("h-10 rounded-full px-4 text-small font-medium transition-colors", level === l.value ? "bg-ink text-paper" : "border border-line hover:bg-surface-2")}
              >
                {l.label}
              </button>
            ))}
          </div>
          <Button variant="ghost" size="sm" className="ml-auto" disabled={!unitLinks} onClick={() => saveText(concept.explanations[level])}>
            <BookmarkPlus aria-hidden="true" className="size-4" /> Save to notes
          </Button>
          </div>
        </Reveal>

        <Reveal index={1} className="text-[17px] leading-8">
          <Markdown>{concept.explanations[level]}</Markdown>
        </Reveal>

        <DrawThis text={concept.explanations[level]} topic={concept.title} resetKey={`${conceptId}:${level}`} onSave={unitLinks ? saveDrawing : undefined} />

        {diagrams.map((d) => (
          <PackDiagram key={d.id} diagram={d} />
        ))}

        {examples.length > 0 && (
          <section aria-label="Worked examples" className="flex flex-col gap-4">
            <h2 className="text-small font-medium uppercase tracking-wide text-ink-2">Worked {examples.length === 1 ? "example" : "examples"}</h2>
            {examples.map((w) => (
              <WorkedExample key={w.id} example={w} />
            ))}
          </section>
        )}
      </div>

      {selected && selectionRect && (
        <div className="fixed z-40 -translate-x-1/2" style={{ top: Math.max(8, selectionRect.top - 48), left: selectionRect.left + selectionRect.width / 2 }}>
          <Button size="sm" className="shadow-float" disabled={!unitLinks} onMouseDown={(e) => e.preventDefault()} onClick={highlight}>
            <Highlighter aria-hidden="true" className="size-4" /> Highlight
          </Button>
        </div>
      )}

      <section aria-label="Explain it another way" className="flex max-w-[720px] flex-col gap-3 rounded-card border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-body font-medium">Not clear yet?</h2>
          {selected ? <Chip tone="outline">Using your selection</Chip> : <span className="text-small text-ink-2">Select words above to aim it at just those.</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          {EXPLAIN_VARIANTS.map((v) => (
            <Button key={v} variant="outline" size="sm" disabled={busy} onClick={() => explain(v)}>
              {run.state.status === "done" && variant === v ? VARIANT_ANOTHER[v] : VARIANT_LABEL[v]}
            </Button>
          ))}
          <Button size="sm" onClick={() => setAskOpen(true)}>
            <MessageCircleQuestion aria-hidden="true" className="size-4" /> Ask about this
          </Button>
        </div>
        {run.state.status === "preparing" && (
          <div>
            <p className="mb-2 text-small text-ink-2">{run.state.fellBack ? cloudDidNotAnswer("Thinking") : run.state.plannedTarget === "device" ? "Thinking on this device…" : "Asking the cloud…"}</p>
            <ShimmerLines lines={3} />
          </div>
        )}
        {(run.state.status === "streaming" || run.state.status === "done") && (
          <div className="rounded-control bg-surface-2 p-4 text-body leading-7">
            {run.state.status === "streaming" ? <StreamText text={run.state.text} /> : <Markdown>{run.state.text}</Markdown>}
          </div>
        )}
        {run.state.status === "failed" && <p className="text-danger">That did not work. Check Device and cloud in the top bar, then try again.</p>}
        {run.state.status === "queued" && <p className="text-ink-2">Saved for when you are online. It runs by itself.</p>}
        {(run.state.trace || run.state.status === "done") && (
          <div className="flex flex-wrap items-center gap-2">
            {run.state.trace && <ResultChip trace={run.state.trace} />}
            {run.state.status === "done" && run.state.text && (
              <Button variant="ghost" size="sm" disabled={!unitLinks} onClick={() => saveText(run.state.text, run.state.trace?.target)}>
                <BookmarkPlus aria-hidden="true" className="size-4" /> Save to notes
              </Button>
            )}
          </div>
        )}
      </section>

      <nav aria-label="Concepts" className="flex max-w-[720px] flex-wrap items-center justify-between gap-3">
        {previous ? (
          <Button variant="ghost" asChild className="h-auto min-h-10 max-w-full whitespace-normal py-1.5 text-left">
            <Link to={learnPath(base, previous.id)}>
              <ArrowLeft aria-hidden="true" className="size-4" /> {previous.title}
            </Link>
          </Button>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link to={listenPath(base, concept.id)}>Listen</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to={teachBackPath(base, concept.id)}>Teach it back</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to={practicePath(base, concept.id)}>Practise this</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to={`/lab?pack=${encodeURIComponent(pack.id)}&concept=${encodeURIComponent(concept.id)}&start=1`}>Try it in the Lab</Link>
          </Button>
        </div>
        {next ? (
          <Button asChild className="h-auto min-h-10 max-w-full whitespace-normal py-1.5 text-left">
            <Link to={learnPath(base, next.id)}>
              {next.title} <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </Button>
        ) : pack.partial && pack.partial.pending.length > 0 ? (
          <span className="self-center text-small text-ink-2">Next: {pack.partial.pending[0]!.title}, being written</span>
        ) : (
          <span />
        )}
      </nav>

      <AskSheet open={askOpen} onOpenChange={setAskOpen} conceptTitle={concept.title} passage={selected || concept.explanations[level]} context={concept.explanations[level]} language={pack.language} />
    </div>
  );
}
