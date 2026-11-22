import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft, ArrowRight, Clock, Globe, Headphones, MessageCircleQuestion, X } from "lucide-react";
import type { Trace } from "@learning-os/kernel";
import { cancelQueued } from "@/ai/runtime";
import { explainTask, isEnglish } from "@/ai/tutorTasks";
import { EXPLAIN_VARIANTS, VARIANT_ANOTHER, VARIANT_LABEL, type ExplainVariant } from "@/ai/tutorPrompts";
import { useKernelRun, type KernelRunState } from "@/ai/useKernelRun";
import { usePlannedRun } from "@/ai/usePlannedRun";
import { RunHint } from "@/components/ai/RunBadge";
import { StreamText } from "@/components/ai/StreamText";
import { Diagram } from "@/components/Diagram";
import { Markdown } from "@/components/Markdown";
import { PackBar } from "@/components/study/PackNav";
import { Segmented } from "@/components/study/Segmented";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { announce } from "@/lib/live";
import { useAuth } from "@/auth/AuthProvider";
import { useViewport } from "@/lib/platform";
import { storage } from "@/lib/storage";
import { useTitle } from "@/lib/useTitle";
import { explainNoteBody, newNote, notesStore } from "@/notes/notes";
import { citationsFor } from "@/study/conceptMap";
import { learnPath, listenPath, practicePath, researchPath, teachBackPath } from "@/study/paths";
import { useReaderSelection } from "@/study/useReaderSelection";
import { Page } from "../Page";
import { AskPanel, useAskThreads } from "./AskPanel";
import { usePack } from "./PackLayout";

const LEVELS = [
  { value: "simple", label: "Simple" },
  { value: "standard", label: "Standard" },
  { value: "deep", label: "Deep" },
] as const;
type Level = (typeof LEVELS)[number]["value"];
const LEVEL_KEY = "learning-os:reader-level";

/** Reading counts as "explained" after this long on a concept, so opening it by mistake does not. */
const READ_DWELL_MS = 8_000;

function savedLevel(): Level {
  const value = storage.get(LEVEL_KEY);
  return LEVELS.some((l) => l.value === value) ? (value as Level) : "standard";
}

/** A finished explanation for this visit. Kept in the tab so a remount (the page stays on the same concept) does not drop it. */
interface SavedExplain {
  v: 1;
  variant: ExplainVariant;
  subject: string;
  text: string;
  trace: Trace;
}

function explainKey(workspaceId: string, packId: string, conceptId: string, level: Level): string {
  return `learning-os:explain:${workspaceId}:${packId}:${conceptId}:${level}`;
}

function readExplain(workspaceId: string, packId: string, conceptId: string, level: Level): SavedExplain | null {
  try {
    const raw = sessionStorage.getItem(explainKey(workspaceId, packId, conceptId, level));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedExplain>;
    if (parsed.v !== 1 || typeof parsed.text !== "string" || parsed.text.length === 0 || !parsed.trace || typeof parsed.subject !== "string") return null;
    if (!EXPLAIN_VARIANTS.includes(parsed.variant as ExplainVariant)) return null;
    return parsed as SavedExplain;
  } catch {
    return null;
  }
}

function writeExplain(workspaceId: string, packId: string, conceptId: string, level: Level, saved: SavedExplain): void {
  try {
    sessionStorage.setItem(explainKey(workspaceId, packId, conceptId, level), JSON.stringify(saved));
  } catch {
    // The tab refused the write (private mode, or it is full). The answer still shows until the page is left.
  }
}

function clearExplain(workspaceId: string, packId: string, conceptId: string, level: Level): void {
  try {
    sessionStorage.removeItem(explainKey(workspaceId, packId, conceptId, level));
  } catch {
    // Nothing stored, or the tab blocked storage.
  }
}

/** Paint a saved highlight over the selected words. Returns a way to remove that paint. No-op where the browser has no Highlight API. */
function paintHighlight(range: Range): () => void {
  const css = (globalThis as { CSS?: { highlights?: { get(name: string): { add(range: Range): void; delete(range: Range): void } | undefined; set(name: string, value: { add(range: Range): void; delete(range: Range): void }): void } } }).CSS;
  const Highlight = (globalThis as { Highlight?: new () => { add(range: Range): void; delete(range: Range): void } }).Highlight;
  if (!css?.highlights || !Highlight) return () => {};
  let bucket = css.highlights.get("learn-highlight");
  if (!bucket) {
    bucket = new Highlight();
    css.highlights.set("learn-highlight", bucket);
  }
  const copy = range.cloneRange();
  bucket.add(copy);
  return () => bucket?.delete(copy);
}

function savedRun(saved: SavedExplain): KernelRunState {
  return { status: "done", text: saved.text, plannedTarget: saved.trace.target, trace: saved.trace, rejected: null, jobId: null, sources: [], supports: [] };
}

/**
 * Learn (S3.4): a concept's explanation at the learner's chosen level, straight from the pack (no AI, no badge), its diagrams
 * and worked examples, and "explain it another way" on the selected words. The explanations stream through the Kernel: on this
 * device when its model is ready (offline too), otherwise in the cloud, and every finished one carries its RunBadge and trace.
 */
export function Learn() {
  const { conceptId = "" } = useParams();
  const { pack, base, record, workspaceId, stored } = usePack();
  const phone = useViewport() === "phone";
  const concept = pack.concepts.find((c) => c.id === conceptId);
  useTitle(concept ? `${concept.title} · ${pack.title}` : pack.title);

  const [level, setLevel] = useState<Level>(savedLevel);
  const readerRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const { selection, clear, savedRange } = useReaderSelection(readerRef);
  const asks = useAskThreads();
  const [params, setParams] = useSearchParams();
  const askOpen = params.get("panel") === "ask";
  const askInput = useRef<HTMLTextAreaElement>(null);

  // Reading is recorded once the concept has been open for a while.
  useEffect(() => {
    if (!concept) return;
    const timer = setTimeout(() => void record({ conceptId: concept.id, type: "explained" }), READ_DWELL_MS);
    return () => clearTimeout(timer);
  }, [concept, record]);

  // A new concept or level is a new passage: drop the selection and any explanation of the old one.
  // The callbacks stay in refs so a shell re-render (the device-status chip updates on its own) cannot
  // run this again and wipe an explanation the learner did not close.
  const run = useKernelRun();
  const { reset } = run;
  const { reset: resetAsks } = asks;
  const dropRef = useRef({ clear, reset, resetAsks });
  dropRef.current = { clear, reset, resetAsks };
  const placeRef = useRef({ workspaceId, packId: stored.packId, conceptId, level });
  useEffect(() => {
    const drop = dropRef.current;
    drop.clear();
    drop.reset();
    drop.resetAsks();
    const prev = placeRef.current;
    const same =
      prev.workspaceId === workspaceId && prev.packId === stored.packId && prev.conceptId === conceptId && prev.level === level;
    if (!same) clearExplain(prev.workspaceId, prev.packId, prev.conceptId, prev.level);
    placeRef.current = { workspaceId, packId: stored.packId, conceptId, level };
  }, [conceptId, level, workspaceId, stored.packId]);

  // "Ask about this" opens the panel (`?panel=ask`, so Back closes it) with the selection quoted, and the cursor in the input.
  const openAsk = (passage: string) => {
    asks.startThread(passage);
    if (!askOpen) setParams({ panel: "ask" });
    setTimeout(() => askInput.current?.focus(), 0);
  };
  const closeAsk = () => {
    setParams({}, { replace: true });
    barRef.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
  };

  if (!concept) return <MissingConcept base={base} />;

  const index = pack.concepts.findIndex((c) => c.id === concept.id);
  const previous = index > 0 ? pack.concepts[index - 1] : undefined;
  const text = concept.explanations[level];
  const diagrams = pack.diagrams.filter((d) => d.conceptId === concept.id);
  const examples = pack.workedExamples.filter((w) => w.conceptIds.includes(concept.id));

  const changeLevel = (next: Level) => {
    storage.set(LEVEL_KEY, next);
    setLevel(next);
  };

  // E, while focus is in the reader, moves to the explain bar. It never fires while typing in a field.
  const onReaderKey = (event: React.KeyboardEvent) => {
    if (event.key.toLowerCase() !== "e" || event.ctrlKey || event.metaKey || event.altKey) return;
    if ((event.target as HTMLElement).closest("input, textarea, [contenteditable]")) return;
    event.preventDefault();
    barRef.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
  };

  return (
    <Page width="reader">
      {phone ? (
        <Link to={base} className="inline-flex min-h-11 items-center gap-1.5 text-body text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          <ArrowLeft aria-hidden className="size-4" />
          {pack.title}
        </Link>
      ) : (
        <PackBar />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Segmented label="Explanation level" value={level} onValueChange={changeLevel} options={LEVELS} />
        </div>
      </div>

      <article className="space-y-4">
        <h1 tabIndex={-1} className="font-serif text-[24px] font-semibold leading-8 outline-none">
          {concept.title}
        </h1>
        <div
          ref={readerRef}
          role="region"
          aria-label="Explanation"
          tabIndex={0}
          onKeyDown={onReaderKey}
          lang={pack.language}
          className="max-w-[68ch] rounded-md font-serif text-reader outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background max-[599px]:text-[17px]"
        >
          <Markdown lang={pack.language}>{text}</Markdown>
          <SourceChips pack={pack} concept={concept} ownFile={stored.origin === "local" || pack.builtOn === "device"} />
        </div>

        {diagrams.map((diagram) => (
          <Diagram key={diagram.id} diagram={diagram} />
        ))}

        {examples.length > 0 && (
          <section aria-labelledby="examples-title" className="max-w-[68ch] space-y-3">
            <h2 id="examples-title" className="font-display text-title-s font-semibold">
              {examples.length === 1 ? "Worked example" : "Worked examples"}
            </h2>
            {examples.map((example) => (
              <div key={example.id} className="space-y-2 rounded-lg border bg-card p-4">
                <div className="font-medium">
                  <Markdown>{example.problem}</Markdown>
                </div>
                <ol className="list-decimal space-y-1 pl-6">
                  {example.steps.map((step, i) => (
                    <li key={i}>
                      <Markdown inline>{step}</Markdown>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </section>
        )}
      </article>

      <Explainer
        barRef={barRef}
        run={run}
        workspaceId={workspaceId}
        packId={stored.packId}
        level={level}
        conceptId={concept.id}
        conceptTitle={concept.title}
        language={pack.language}
        passage={selection || text}
        selection={selection}
        context={text}
        highlightRange={savedRange}
        onAsk={() => openAsk(selection)}
      />

      {askOpen && (
        <AskPanel
          threads={asks.threads}
          inputRef={askInput}
          onAsk={(question) => asks.ask(question, { conceptTitle: concept.title, context: text, language: pack.language })}
          onSettle={asks.settle}
          onClose={closeAsk}
        />
      )}

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        {previous ? (
          <Button asChild variant="ghost" className="pointer-coarse:h-11">
            <Link to={learnPath(base, previous.id)}>
              <ArrowLeft aria-hidden />
              Previous: {previous.title}
            </Link>
          </Button>
        ) : (
          <span />
        )}
        <Button asChild variant="ghost" className="pointer-coarse:h-11">
          <Link to={researchPath(workspaceId, { q: concept.title, packId: stored.packId, conceptId: concept.id })}>
            <Globe aria-hidden />
            Research this on the web
          </Link>
        </Button>
        <Button asChild variant="ghost" className="pointer-coarse:h-11">
          <Link to={listenPath(base, concept.id)}>
            <Headphones aria-hidden />
            Listen
          </Link>
        </Button>
        <Button asChild variant="outline" className="pointer-coarse:h-11 max-[599px]:w-full">
          <Link to={teachBackPath(base, concept.id)}>Teach it back</Link>
        </Button>
        <Button asChild className="pointer-coarse:h-11 max-[599px]:w-full">
          <Link to={practicePath(base, concept.id)}>
            Practice this concept
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </footer>
    </Page>
  );
}

interface ExplainerProps {
  barRef: React.RefObject<HTMLDivElement | null>;
  run: ReturnType<typeof useKernelRun>;
  workspaceId: string;
  packId: string;
  level: Level;
  conceptId: string;
  conceptTitle: string;
  language: string;
  /** What to explain: the selected words, or the whole explanation when nothing is selected. */
  passage: string;
  selection: string;
  context: string;
  /** The range from when the words were selected. A toolbar click has already cleared the browser selection. */
  highlightRange(): Range | null;
  /** "Ask about this": start a question about the selected words. */
  onAsk(): void;
}

/** The explain bar and its result. Everything here that starts a model call goes through the Kernel. */
function Explainer({ barRef, run, workspaceId, packId, level, conceptId, conceptTitle, language, passage, selection, context, highlightRange, onAsk }: ExplainerProps) {
  const { record } = usePack();
  const { user } = useAuth();
  const { state, run: start, stop, reset } = run;
  const [saved, setSaved] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [last, setLast] = useState<{ variant: ExplainVariant; passage: string; previous?: string; subject: string; level: Level } | null>(null);
  const recorded = useRef<string | null>(null);
  // Close hides the answer for good. A remount that the learner did not ask for (device status, a pack reload) leaves this false and shows the saved one.
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
  }, [workspaceId, packId, conceptId, level]);

  const build = useCallback(
    (variant: ExplainVariant, from: string, previous?: string) => explainTask({ conceptTitle, variant, passage: from, context, language, previous }),
    [conceptTitle, context, language],
  );

  // Where a press would run right now: the label beside the bar, before anything starts.
  const planned = usePlannedRun(useMemo(() => build("simpler", passage), [build, passage]));
  const blocked = planned === "blocked";

  const ask = (variant: ExplainVariant, previous?: string) => {
    // What the overline names: the selected words (plain text from the page), or the concept when the whole explanation is meant.
    const subject = selection ? (selection.length > 60 ? `${selection.slice(0, 60)}…` : selection) : conceptTitle;
    closed.current = false;
    setSaved(false);
    setSaveFailed(false);
    clearExplain(workspaceId, packId, conceptId, level);
    setLast({ variant, passage, previous, subject, level });
    void start(build(variant, passage, previous));
  };

  const saveNote = async () => {
    const variant = shown?.variant;
    const subject = shown?.subject;
    const target = live.trace?.target;
    const text = live.text.trim();
    if (!user || saved || !variant || !subject || !text || (target !== "device" && target !== "cloud")) return;
    try {
      await notesStore(user.uid).add(
        newNote({
          workspaceId,
          packId,
          conceptId,
          anchor: subject.slice(0, 500),
          ranOn: target,
          body: explainNoteBody(VARIANT_LABEL[variant], subject, text),
        }),
      );
      setSaved(true);
      setSaveFailed(false);
      announce("Saved to notes.");
    } catch {
      setSaveFailed(true);
    }
  };

  const highlight = async () => {
    if (!user || !selection) return;
    const range = highlightRange();
    const undoPaint = range ? paintHighlight(range) : () => {};
    try {
      const note = newNote({ kind: "highlight", workspaceId, packId, conceptId, anchor: selection.slice(0, 500), body: "" });
      await notesStore(user.uid).add(note);
      toast("Highlighted and saved to Notes", {
        action: {
          label: "Undo",
          onClick: () => {
            undoPaint();
            void notesStore(user.uid).remove(note.id);
          },
        },
      });
      announce("Highlighted and saved to Notes");
    } catch {
      undoPaint();
      toast("That could not be saved on this device.");
    }
  };

  const dismiss = () => {
    closed.current = true;
    clearExplain(workspaceId, packId, conceptId, level);
    setLast(null);
    reset();
  };

  const retry = () => {
    if (last) void start(build(last.variant, last.passage, last.previous));
  };
  const useCloud = () => {
    if (!last) return;
    const task = build(last.variant, last.passage, last.previous);
    void start({ ...task, needs: [...(task.needs ?? []), "learner-chose-cloud"] });
  };
  const cloudAvailable = usePlannedRun(
    useMemo(() => {
      const task = build("simpler", passage);
      return { ...task, needs: [...(task.needs ?? []), "learner-chose-cloud" as const] };
    }, [build, passage]),
  ) === "cloud";

  // The command palette's "explain this simpler" arrives as `?explain=simpler`: run it once on the selected words (or the whole
  // explanation), then drop the parameter so a reload or Back does not run it again. Deferred a tick so the page's own reset
  // on opening a concept does not clear it.
  const [params, setParams] = useSearchParams();
  const wantsSimpler = params.get("explain") === "simpler";
  const latest = useRef({ ask, blocked });
  latest.current = { ask, blocked };
  useEffect(() => {
    if (!wantsSimpler) return;
    const timer = setTimeout(() => {
      if (!latest.current.blocked) latest.current.ask("simpler");
      setParams((current) => {
        const next = new URLSearchParams(current);
        next.delete("explain");
        return next;
      }, { replace: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [wantsSimpler, setParams]);

  // A finished explanation counts as the concept explained, with how long it took, and stays for this visit.
  useEffect(() => {
    if (state.status !== "done" || !state.trace || !last || last.level !== level || recorded.current === state.trace.taskId) return;
    recorded.current = state.trace.taskId;
    writeExplain(workspaceId, packId, conceptId, level, { v: 1, variant: last.variant, subject: last.subject, text: state.text, trace: state.trace });
    void record({ conceptId, type: "explained", durationMs: Math.round(state.trace.latencyMs), ranOn: state.trace.target });
    announce(`${state.trace.target === "device" ? "Explained on this device" : "Explained by the cloud"}.`);
  }, [state.status, state.trace, state.text, last, record, conceptId, workspaceId, packId, level]);

  const kept = state.status === "idle" && !closed.current ? readExplain(workspaceId, packId, conceptId, level) : null;
  const live = kept ? savedRun(kept) : state;
  const shown = last ?? (kept ? { variant: kept.variant, passage, subject: kept.subject } : null);

  const english = isEnglish(language);
  const showLanguageNote = live.status === "done" && !english;

  return (
    <section aria-labelledby="explain-title" className="space-y-3">
      <div ref={barRef} role="toolbar" aria-label="Explain selection" className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3">
        <h2 id="explain-title" className="mr-1 text-body font-medium">
          {selection ? "Explain selection" : "Explain it another way"}
        </h2>
        {EXPLAIN_VARIANTS.map((variant) => (
          <Button
            key={variant}
            type="button"
            size="sm"
            variant="secondary"
            disabled={blocked}
            onClick={() => ask(variant)}
            className="pointer-coarse:h-11"
          >
            {VARIANT_LABEL[variant]}
          </Button>
        ))}
        <Button type="button" size="sm" variant="secondary" disabled={!selection} onClick={onAsk} className="pointer-coarse:h-11">
          <MessageCircleQuestion aria-hidden />
          Ask about this
        </Button>
        <Button type="button" size="sm" variant="secondary" disabled={!selection || !user} onClick={() => void highlight()} className="pointer-coarse:h-11">
          Highlight
        </Button>
        <span className="ml-auto">
          {planned === "queued" ? (
            <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
              <Clock aria-hidden className="size-3.5" />
              Waits until you're online
            </span>
          ) : blocked ? (
            <span className="text-caption text-muted-foreground">Not available here right now</span>
          ) : (
            <RunHint target={planned} />
          )}
        </span>
      </div>
      <p className="text-caption text-muted-foreground">
        {selection ? "Explaining the words you selected." : "Select words in the explanation to explain or ask about just those, or press E."}
      </p>

      <StreamText
        state={live}
        onStop={stop}
        onRetry={retry}
        onUseCloud={cloudAvailable ? useCloud : undefined}
        onCancel={state.jobId ? () => void cancelQueued(state.jobId!).then(reset) : undefined}
        lang={english ? undefined : language}
        header={shown && live.status !== "idle" ? `${VARIANT_LABEL[shown.variant]} · ${shown.subject}` : undefined}
        actions={
          shown && live.status === "done" ? (
            <>
              {shown.variant !== "simpler" ? (
                <>
                  <Button size="sm" variant="secondary" onClick={() => ask("simpler", live.text)} className="pointer-coarse:h-11">
                    Simpler
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => ask(shown.variant, live.text)} className="pointer-coarse:h-11">
                    {VARIANT_ANOTHER[shown.variant]}
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => ask("simpler", live.text)} className="pointer-coarse:h-11">
                  Simpler still
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={saved || !user} onClick={() => void saveNote()} className="pointer-coarse:h-11">
                {saved ? "Saved to notes" : "Save to notes"}
              </Button>
              <Button size="sm" variant="ghost" onClick={dismiss} className="pointer-coarse:h-11">
                Close
              </Button>
            </>
          ) : undefined
        }
      />
      {saveFailed && (
        <p role="alert" className="text-caption text-destructive">
          That could not be saved on this device.
        </p>
      )}
      {showLanguageNote && <p className="text-caption text-muted-foreground">On-device answers are in English, so the cloud answered this one.</p>}
    </section>
  );
}

function SourceChips({ pack, concept, ownFile }: { pack: Parameters<typeof citationsFor>[0]; concept: Parameters<typeof citationsFor>[1]; ownFile: boolean }) {
  const [params, setParams] = useSearchParams();
  const citations = citationsFor(pack, concept);
  const open = params.get("panel") === "source";
  const index = Number(params.get("ref"));
  const citation = citations[index];
  const heading = useRef<HTMLHeadingElement>(null);
  const chips = useRef<Array<HTMLButtonElement | null>>([]);
  function close() {
    const back = index;
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("panel");
      next.delete("ref");
      return next;
    }, { replace: true });
    queueMicrotask(() => chips.current[back]?.focus());
  }
  useEffect(() => {
    if (open) heading.current?.focus();
  }, [open, index]);
  if (citations.length === 0) return null;
  return (
    <div className="mt-4 space-y-3">
      <ul className="flex flex-wrap gap-2">
        {citations.map((item, itemIndex) => (
          <li key={item.label}>
            <button
              type="button"
              ref={(node) => {
                chips.current[itemIndex] = node;
              }}
              className="rounded-full border bg-primary-soft px-2.5 py-1 text-caption pointer-coarse:min-h-11 forced-colors:border-[CanvasText]"
              aria-label={item.name}
              onClick={() =>
                setParams((current) => {
                  const next = new URLSearchParams(current);
                  next.set("panel", "source");
                  next.set("ref", String(itemIndex));
                  return next;
                })
              }
            >
              {item.label}
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <aside
          aria-label="Source"
          className="space-y-3 rounded-lg border bg-card p-4"
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            close();
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <h2 ref={heading} tabIndex={-1} className="font-display text-title-s font-semibold outline-none">
              {citation ? citation.label : "Source"}
            </h2>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label="Close source"
              className="pointer-coarse:h-11"
              onClick={close}
            >
              <X aria-hidden />
              Close source
            </Button>
          </div>
          {citation ? (
            <p className="text-caption text-muted-foreground">
              {ownFile
                ? "The original file stays on this device. The pack records the page, not a copy of the file."
                : "The original file is on your teacher's device. The pack records the page, not a copy of the file."}
            </p>
          ) : (
            <p className="text-body">This source isn't in the pack any more.</p>
          )}
        </aside>
      )}
    </div>
  );
}

function MissingConcept({ base }: { base: string }) {
  useTitle("Concept not found");
  return (
    <Page width="reader">
      <h1 tabIndex={-1} className="font-display text-title-m font-semibold outline-none">
        We can't find that concept
      </h1>
      <p className="text-body text-muted-foreground">It may be from a different version of this pack.</p>
      <Button asChild className="pointer-coarse:h-11">
        <Link to={base}>Back to the pack</Link>
      </Button>
    </Page>
  );
}
