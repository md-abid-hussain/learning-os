import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { useLocation } from "react-router";
import { BookOpen, CircleAlert, ClipboardCheck, Info, Layers, Lightbulb, ListChecks, Mic, MicOff, Network, Play, Square, Target, X } from "lucide-react";
import { getKernel, useRuntime } from "@/ai/runtime";
import { Button } from "@/components/ui/button";
import { RunHint } from "@/components/ai/RunBadge";
import { Command, CommandDialog, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";

import { useOverlay } from "@/lib/useOverlay";
import { RANKED_TEXT } from "@/study/packSearch";
import { searchConcepts, searchConceptsLocal, type ConceptSearch } from "./conceptSearch";
import { INTENTS, intentTask, parseAnswer, planIntent, type CatalogPack, type IntentId, type PlannedAction } from "./intents";
import { useVoiceCommand, VOICE_COPY } from "./useVoiceCommand";

export interface PaletteItem {
  id: string;
  group: "Do" | "Go to";
  label: string;
  /** Quiet text at the row's end: "App", "Settings". */
  hint?: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /** Extra words the search matches. */
  keywords?: string[];
  /** Where this action runs, when it uses AI. Not set for plain navigation. */
  runs?: "device" | "cloud";
  /** For navigation items: the route to open. */
  to?: string;
  run?(): void;
  /** An action that changes data asks first: "Move 12 due cards to Friday?" */
  confirm?: string;
}

type Understanding =
  | { state: "idle" }
  | { state: "working" }
  | { state: "understood"; item: PaletteItem; where: "device" | "cloud" }
  /** Understood, but there is nothing to do about it right now ("No cards are due"). */
  | { state: "nothing"; reason: string }
  | { state: "unclear" }
  | { state: "needs-internet" };

const DEBOUNCE_MS = 600;

const INTENT_ICON: Record<IntentId, PaletteItem["icon"]> = {
  quiz: ListChecks,
  learn: BookOpen,
  weak: Target,
  cards: Layers,
  map: Network,
  test: ClipboardCheck,
  simpler: Lightbulb,
  continue: Play,
};

/** A request the model understood, as a row. Nothing is run by showing it. */
export function itemForAction(action: PlannedAction): PaletteItem {
  return { id: `intent-${action.intent}`, group: "Do", label: action.label, icon: INTENT_ICON[action.intent], to: action.to, confirm: action.confirm };
}
const MIN_FREE_TEXT = 3;

function matches(item: PaletteItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [item.label, ...(item.keywords ?? [])].some((text) => text.toLowerCase().includes(q));
}

/**
 * The command palette on shadcn's Command, in a Radix dialog named "Command palette". Matches render first and
 * need no AI. Free text that matches nothing is classified through the Kernel and shown as the action it
 * would run, with where it will run, before anything happens.
 */
export interface CommandPaletteProps {
  items: PaletteItem[];
  /** The packs on this device with the learner's state, read when a request needs them. */
  loadCatalog(): Promise<CatalogPack[]>;
  workspaceId: string;
  /** A learner in a class workspace, who has tests from their teacher. */
  hasTeacherTests: boolean;
}

export function CommandPalette({ items, loadCatalog, workspaceId, hasTeacherTests }: CommandPaletteProps) {
  const { open, setOpen, closeAndGo } = useOverlay("palette");
  const { pathname } = useLocation();
  const runtime = useRuntime();
  const [query, setQuery] = useState("");
  const [understanding, setUnderstanding] = useState<Understanding>({ state: "idle" });
  const [confirming, setConfirming] = useState<PaletteItem | null>(null);
  const voice = useVoiceCommand((text) => {
    setQuery(text);
    setConfirming(null);
  }, open);
  const listening = voice.phase === "listening";

  // Hold Ctrl+Space to speak, release to stop (S5.3). Typing is always the alternative.
  const held = useRef(false);
  const { start: startVoice, stop: stopVoice } = voice;
  useEffect(() => {
    if (!open) return;
    const down = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.code !== "Space" || event.repeat) return;
      event.preventDefault();
      held.current = true;
      void startVoice();
    };
    const up = (event: KeyboardEvent) => {
      if (!held.current || (event.code !== "Space" && event.key !== "Control")) return;
      held.current = false;
      void stopVoice();
    };
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    return () => {
      removeEventListener("keydown", down);
      removeEventListener("keyup", up);
    };
  }, [open, startVoice, stopVoice]);

  // Ctrl+K (Cmd+K on macOS) opens it from anywhere in the shell.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(!open);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setUnderstanding({ state: "idle" });
      setConfirming(null);
      setSelected("");
    }
  }, [open]);

  const found = useMemo(() => items.filter((item) => matches(item, query)), [items, query]);

  // Concepts in the packs on this device that match the words. BM25 shows at once (no model, works offline); if the best two are
  // close, the on-device model puts them in order a moment later and the row under the list says so.
  // The row Enter would run. A request the model understood takes it, even though the concept rows (found sooner) were there first.
  const [selected, setSelected] = useState("");
  useEffect(() => {
    if (understanding.state === "understood") setSelected(understanding.item.id);
  }, [understanding]);
  const [conceptResults, setConceptResults] = useState<ConceptSearch | null>(null);
  useEffect(() => {
    const text = query.trim();
    if (!open || text.length < 2) {
      setConceptResults(null);
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const catalog = await loadCatalog();
        if (abort.signal.aborted) return;
        const local = searchConceptsLocal(text, catalog, 4);
        setConceptResults({ hits: local, rankedBy: "search" });
        if (local.length < 2) return;
        // Typing stays instant: this never leaves the device, and a failure only leaves the BM25 order in place.
        setConceptResults(await searchConcepts(text, catalog, { limit: 4, kernel: getKernel(), signal: abort.signal, deviceOnly: true }));
      } catch {
        // Nothing found, or no packs here: the palette just shows its other rows.
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
    // `loadCatalog` is rebuilt with the shell; the text and the open state are what should restart a search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open]);

  // Classification starts only when nothing matches, after typing pauses.
  useEffect(() => {
    const text = query.trim();
    if (found.length > 0 || text.length < MIN_FREE_TEXT) {
      setUnderstanding({ state: "idle" });
      return;
    }
    const kernel = getKernel();
    const task = intentTask(text, items.map((item) => ({ id: item.id, label: item.label })));
    const decision = kernel?.plan(task);
    if (!kernel || !decision || decision.action !== "run") {
      // Offline with no local model: the Kernel would only queue it, and free text should not wait.
      setUnderstanding({ state: runtime.online ? "unclear" : "needs-internet" });
      return;
    }
    setUnderstanding({ state: "working" });
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await kernel.run({ ...task, signal: abort.signal });
        if (abort.signal.aborted) return;
        const where = result.status === "done" ? result.trace.target : decision.target;
        const answer = result.status === "done" ? parseAnswer(result.text, [...INTENTS.map((i) => i.id), ...items.map((i) => i.id)]) : null;
        const intent = INTENTS.find((i) => i.id === answer);
        if (intent) {
          // Which pack or concept is meant comes from the packs on this device, never from the model.
          const catalog = await loadCatalog();
          if (abort.signal.aborted) return;
          const planned = planIntent(intent.id, text, catalog, { workspaceId, pathname, hasTeacherTests });
          setUnderstanding(planned.ok ? { state: "understood", item: itemForAction(planned.action), where } : { state: "nothing", reason: planned.reason });
          return;
        }
        const item = items.find((candidate) => candidate.id === answer);
        setUnderstanding(item ? { state: "understood", item, where } : { state: "unclear" });
      } catch {
        if (!abort.signal.aborted) setUnderstanding({ state: "unclear" });
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
    // `items` changes identity on every render of the shell; the text is what should restart classification.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, found.length, runtime.online, pathname]);

  const run = (item: PaletteItem) => {
    if (item.confirm && confirming?.id !== item.id) {
      setConfirming(item);
      return;
    }
    if (item.to) closeAndGo(item.to);
    else {
      setOpen(false);
      item.run?.();
    }
  };

  const groups = (["Do", "Go to"] as const).map((group) => ({ group, rows: found.filter((item) => item.group === group) })).filter((entry) => entry.rows.length > 0);
  const conceptHits = conceptResults?.hits ?? [];
  const resultCount = found.length + conceptHits.length + (understanding.state === "understood" ? 1 : 0);

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Command palette"
      description="Go to an app or do something."
      contentProps={{
        // While listening, Escape stops listening first; a second Escape closes the palette.
        onEscapeKeyDown: (event) => {
          if (voice.phase === "listening") {
            event.preventDefault();
            held.current = false;
            void voice.stop();
          }
        },
      }}
      className="top-[96px] translate-y-0 data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 motion-reduce:animate-none max-[599px]:inset-0 max-[599px]:top-0 max-[599px]:left-0 max-[599px]:h-dvh max-[599px]:max-w-none max-[599px]:translate-x-0 max-[599px]:rounded-none max-[599px]:border-0 max-[599px]:pt-[env(safe-area-inset-top)] min-[600px]:max-w-[640px] min-[600px]:shadow-dialog"
    >
      <Command shouldFilter={false} loop value={selected} onValueChange={setSelected} className="max-[599px]:h-full">
        <CommandInput
          value={query}
          onValueChange={(value) => {
            setQuery(value);
            setConfirming(null);
            voice.typed();
          }}
          trailing={
            <Button
              type="button"
              size="icon"
              variant={listening ? "default" : "ghost"}
              aria-pressed={listening}
              aria-label={listening ? "Stop listening" : voice.disabled ? "Voice commands unavailable" : "Speak a command (hold Ctrl Space)"}
              disabled={voice.disabled || voice.phase === "transcribing"}
              onClick={() => void (listening ? voice.stop() : voice.start())}
              className={listening ? "shrink-0 outline outline-2 outline-offset-2 outline-ring pointer-coarse:size-11" : "shrink-0 pointer-coarse:size-11"}
            >
              {voice.disabled ? <MicOff aria-hidden /> : listening ? <Square aria-hidden /> : <Mic aria-hidden />}
            </Button>
          }
          placeholder="Go to, or do something…"
          aria-label="Go to, or do something"
        />

        {/* Status rows are not options, so arrow keys never land on them. */}
        <div role="status" aria-live="polite" className="empty:hidden">
          {voice.message && !(voice.message === VOICE_COPY.transcribed && !voice.heard) && (
            <p className="flex items-center gap-2 px-4 py-3 text-body text-muted-foreground">
              {voice.phase === "transcribing" && <Spinner aria-hidden className="size-4 motion-reduce:animate-none" />}
              {listening && (
                <span aria-hidden className="inline-block h-2 w-20 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-primary motion-safe:transition-[width]" style={{ width: `${Math.round(8 + voice.level * 92)}%` }} />
                </span>
              )}
              {listening ? VOICE_COPY.listening : voice.message}
            </p>
          )}
          {understanding.state === "working" && (
            <p className="flex items-center gap-2 px-4 py-3 text-body text-muted-foreground">
              <Spinner aria-hidden className="size-4 motion-reduce:animate-none" />
              Working out what you mean…
            </p>
          )}
          {understanding.state === "unclear" && (
            <p className="flex items-center gap-2 px-4 py-3 text-body">
              <Info aria-hidden className="size-4 shrink-0 text-info" />
              We couldn't work that out. Try a short phrase, like “quiz me on fractions”.
            </p>
          )}
          {understanding.state === "nothing" && (
            <p className="flex items-center gap-2 px-4 py-3 text-body">
              <Info aria-hidden className="size-4 shrink-0 text-info" />
              {understanding.reason}
            </p>
          )}
          {understanding.state === "needs-internet" && (
            <p className="flex items-center gap-2 px-4 py-3 text-body">
              <CircleAlert aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              Free text needs the internet on this device. Try an app or pack name.
            </p>
          )}
          {understanding.state === "understood" && (
            <p className="px-4 py-3 text-caption text-muted-foreground">
              {understanding.where === "device" ? "Understood on this device." : "Understood in the cloud."} Nothing changes until you press Enter.
            </p>
          )}
          {query.trim() && resultCount > 0 && <span className="sr-only">{resultCount} results</span>}
        </div>

        <CommandList className="max-h-[420px] flex-1 max-[599px]:max-h-none">
          {confirming ? (
            <CommandGroup heading="Confirm">
              <CommandItem value="confirm" onSelect={() => run(confirming)} className="group min-h-11">
                <span className="flex-1">{confirming.confirm}</span>
                <span className="hidden text-caption text-muted-foreground group-data-[selected=true]:inline">Enter to confirm</span>
              </CommandItem>
              <CommandItem value="cancel" onSelect={() => setConfirming(null)} className="group min-h-11">
                <X aria-hidden />
                <span className="flex-1">Cancel</span>
                <Kbd>Esc</Kbd>
              </CommandItem>
            </CommandGroup>
          ) : (
            <>
              {understanding.state === "understood" && (
                <CommandGroup heading="Ask">
                  <Row item={understanding.item} runs={understanding.where} onRun={() => run(understanding.item)} showEnter />
                </CommandGroup>
              )}
              {groups.map(({ group, rows }) => (
                <CommandGroup key={group} heading={group}>
                  {rows.map((item) => (
                    <Row key={item.id} item={item} runs={item.runs} onRun={() => run(item)} />
                  ))}
                </CommandGroup>
              ))}
              {conceptHits.length > 0 && (
                <CommandGroup heading="In your packs">
                  {conceptHits.map((hit) => (
                    <Row
                      key={`${hit.pack.packId}/${hit.concept.id}`}
                      item={{ id: `concept-${hit.pack.packId}-${hit.concept.id}`, group: "Go to", label: hit.concept.title, hint: hit.pack.title, icon: BookOpen, to: hit.to }}
                      onRun={() => closeAndGo(hit.to)}
                    />
                  ))}
                  <p className="px-3 pb-2 text-caption text-muted-foreground">{RANKED_TEXT[conceptResults!.rankedBy][0]!.toUpperCase() + RANKED_TEXT[conceptResults!.rankedBy].slice(1)}.</p>
                </CommandGroup>
              )}
            </>
          )}
        </CommandList>

        <div className="hidden items-center gap-4 border-t px-4 py-2 text-caption text-muted-foreground min-[600px]:flex">
          <span>↑ ↓ to move</span>
          <span>Enter to run</span>
          <span>Esc to close</span>
          <span>Hold Ctrl+Space to speak</span>
        </div>
      </Command>
    </CommandDialog>
  );
}

function Row({ item, runs, onRun, showEnter }: { item: PaletteItem; runs?: "device" | "cloud"; onRun(): void; showEnter?: boolean }) {
  return (
    <CommandItem value={item.id} onSelect={onRun} className="group min-h-11 gap-3 max-[599px]:flex-wrap">
      <item.icon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 break-words">{item.label}</span>
      {runs && <RunHint target={runs} className="max-[599px]:order-last max-[599px]:basis-full max-[599px]:pl-8" />}
      {item.hint && <span className="text-caption text-muted-foreground">{item.hint}</span>}
      <span className={showEnter ? "inline text-caption text-muted-foreground pointer-coarse:hidden" : "hidden text-caption text-muted-foreground group-data-[selected=true]:inline pointer-coarse:hidden"}>
        <Kbd>Enter</Kbd>
      </span>
    </CommandItem>
  );
}

