import { FileText, Globe, Link2, NotebookPen } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useRuntime } from "@/kernel/runtime";
import { cn } from "@/lib/utils";
import { addFile, addNote, addSearch, addUrl } from "./lib/sources";

type Mode = "note" | "file" | "link" | "search";
const MODES: { value: Mode; label: string; icon: typeof FileText; where: string }[] = [
  { value: "note", label: "Note", icon: NotebookPen, where: "Stays on this device." },
  { value: "file", label: "File", icon: FileText, where: "Read in your browser. Stays on this device." },
  { value: "link", label: "Link", icon: Link2, where: "Only the address goes to the cloud, which reads the page." },
  { value: "search", label: "Web search", icon: Globe, where: "Only your search words go to the cloud (Google Search)." },
];

/** Add something to the library: a note, a text file, a web page or a web search. Each says where it runs before it starts. */
export function AddSourceSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [mode, setMode] = useState<Mode>("note");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const { online } = useRuntime();
  const cloud = mode === "link" || mode === "search";
  const current = MODES.find((m) => m.value === mode)!;

  const done = () => {
    setTitle("");
    setText("");
    setError(null);
    onOpenChange(false);
  };

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      if (mode === "note") {
        if (!text.trim()) throw new Error("Write or paste some text first.");
        await addNote(title, text);
      } else if (mode === "link") await addUrl(text);
      else if (mode === "search") await addSearch(text);
      else {
        const f = file.current?.files?.[0];
        if (!f) throw new Error("Choose a file first.");
        if (!/\.(txt|md|markdown)$/i.test(f.name) && !f.type.startsWith("text/")) throw new Error("Only text files (.txt or .md) can be read for now.");
        if (f.size > 5_000_000) throw new Error("That file is over 5 MB.");
        await addFile(f);
      }
      done();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto">
        <SheetTitle className="font-serif text-h3">Add to your library</SheetTitle>
        <SheetDescription className="text-ink-2">It is split into passages and indexed on this device, so you can ask across everything and get cited answers.</SheetDescription>
        <div role="tablist" aria-label="What to add" className="grid grid-cols-4 gap-1.5">
          {MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              role="tab"
              aria-selected={mode === m.value}
              onClick={() => {
                setMode(m.value);
                setError(null);
              }}
              className={cn("flex h-16 flex-col items-center justify-center gap-1 rounded-card border text-small font-medium transition-colors", mode === m.value ? "border-ink bg-surface-2" : "border-line hover:bg-surface-2")}
            >
              <m.icon aria-hidden="true" className="size-5" />
              {m.label}
            </button>
          ))}
        </div>
        <p className={cn("rounded-control px-3 py-2 text-small", cloud ? "bg-cloud-soft text-cloud" : "bg-device-soft text-device")}>{current.where}</p>

        {mode === "note" && (
          <>
            <label className="flex flex-col gap-1.5 text-small text-ink-2">
              Title
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className="h-11 rounded-control border border-line bg-paper px-3 text-body text-ink" />
            </label>
            <label className="flex flex-col gap-1.5 text-small text-ink-2">
              Text
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} className="resize-y rounded-control border border-line bg-paper p-3 text-body text-ink" />
            </label>
          </>
        )}
        {mode === "link" && (
          <label className="flex flex-col gap-1.5 text-small text-ink-2">
            Web address
            <input value={text} onChange={(e) => setText(e.target.value)} inputMode="url" placeholder="https://" className="h-11 rounded-control border border-line bg-paper px-3 text-body text-ink" />
          </label>
        )}
        {mode === "search" && (
          <label className="flex flex-col gap-1.5 text-small text-ink-2">
            What to look up
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="for example: how B-trees stay balanced" className="h-11 rounded-control border border-line bg-paper px-3 text-body text-ink" />
          </label>
        )}
        {mode === "file" && (
          <label className="flex flex-col gap-1.5 text-small text-ink-2">
            Text file (.txt or .md)
            <input ref={file} type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" className="rounded-control border border-dashed border-line p-4 text-body text-ink" />
          </label>
        )}

        {cloud && !online && <p className="text-small text-ink-2">You are offline. This needs the cloud, so it will fail until you are back online. You can try it again from the Jobs tray.</p>}
        {error && (
          <p role="alert" className="text-small text-danger">
            {error}
          </p>
        )}
        <Button onClick={() => void submit()} disabled={busy} className="self-start">
          {busy ? "Adding…" : "Add"}
        </Button>
      </SheetContent>
    </Sheet>
  );
}
