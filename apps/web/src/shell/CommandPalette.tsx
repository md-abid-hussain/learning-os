import { useEffect, useMemo, useState, type ComponentType } from "react";
import { CircleAlert, Info, X } from "lucide-react";
import { getKernel, useRuntime } from "@/ai/runtime";
import { RunHint } from "@/components/ai/RunBadge";
import { Command, CommandDialog, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";

import { useOverlay } from "@/lib/useOverlay";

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
  | { state: "unclear" }
  | { state: "needs-internet" };

const DEBOUNCE_MS = 600;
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
export function CommandPalette({ items }: { items: PaletteItem[] }) {
  const { open, setOpen, closeAndGo } = useOverlay("palette");
  const runtime = useRuntime();
  const [query, setQuery] = useState("");
  const [understanding, setUnderstanding] = useState<Understanding>({ state: "idle" });
  const [confirming, setConfirming] = useState<PaletteItem | null>(null);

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
    }
  }, [open]);

  const found = useMemo(() => items.filter((item) => matches(item, query)), [items, query]);

  // Classification starts only when nothing matches, after typing pauses.
  useEffect(() => {
    const text = query.trim();
    if (found.length > 0 || text.length < MIN_FREE_TEXT) {
      setUnderstanding({ state: "idle" });
      return;
    }
    const kernel = getKernel();
    const task = {
      kind: "classify" as const,
      urgency: "interactive" as const,
      queueIfOffline: false,
      maxOutputTokens: 16,
      system:
        "You route a short request to one action. Reply with exactly one action id from the list, or the word none. Never explain.\n" +
        items.map((item) => `${item.id}: ${item.label}`).join("\n"),
      parts: [{ type: "text" as const, text }],
    };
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
        const answer = result.status === "done" ? result.text.trim().toLowerCase() : "none";
        const item = items.find((candidate) => answer.includes(candidate.id.toLowerCase()));
        setUnderstanding(item ? { state: "understood", item, where: result.status === "done" ? result.trace.target : decision.target } : { state: "unclear" });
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
  }, [query, found.length, runtime.online]);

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
  const resultCount = found.length + (understanding.state === "understood" ? 1 : 0);

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Command palette"
      description="Go to an app or do something."
      className="top-[96px] translate-y-0 data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 motion-reduce:animate-none max-[599px]:inset-0 max-[599px]:top-0 max-[599px]:left-0 max-[599px]:h-dvh max-[599px]:max-w-none max-[599px]:translate-x-0 max-[599px]:rounded-none max-[599px]:border-0 max-[599px]:pt-[env(safe-area-inset-top)] min-[600px]:max-w-[640px] min-[600px]:shadow-dialog"
    >
      <Command shouldFilter={false} loop className="max-[599px]:h-full">
        <CommandInput
          value={query}
          onValueChange={(value) => {
            setQuery(value);
            setConfirming(null);
          }}
          placeholder="Go to, or do something…"
          aria-label="Go to, or do something"
        />

        {/* Status rows are not options, so arrow keys never land on them. */}
        <div role="status" aria-live="polite" className="empty:hidden">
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
            </>
          )}
        </CommandList>

        <div className="hidden items-center gap-4 border-t px-4 py-2 text-caption text-muted-foreground min-[600px]:flex">
          <span>↑ ↓ to move</span>
          <span>Enter to run</span>
          <span>Esc to close</span>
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

