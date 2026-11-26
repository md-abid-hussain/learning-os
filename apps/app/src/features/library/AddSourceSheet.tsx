import { Camera, FileText, Globe, Link2, NotebookPen } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { CloudUnreachable } from "@/components/ui/cloud-unreachable";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { isCloudRefusal } from "@/jobs/labels";
import { useRuntime } from "@/kernel/runtime";
import { cn } from "@/lib/utils";
import { addFile, addNote, addPdf, addPhoto, addSearch, addUrl } from "./lib/sources";

type Mode = "note" | "file" | "photo" | "link" | "search";
const MODES: { value: Mode; label: string; icon: typeof FileText; where: string }[] = [
  { value: "note", label: "Note", icon: NotebookPen, where: "Stays on this device." },
  { value: "file", label: "File", icon: FileText, where: "Read in your browser and kept on this device. A scanned PDF is read page by page, like a photo." },
  { value: "photo", label: "Photo", icon: Camera, where: "A model reads the photo: on this device when its model is ready, otherwise in the cloud." },
  { value: "link", label: "Link", icon: Link2, where: "Only the address goes to the cloud, which reads the page." },
  { value: "search", label: "Search", icon: Globe, where: "Only your search words go to the cloud (Google Search)." },
];

/** Add something to the library: a note, a text file, a web page or a web search. Each says where it runs before it starts. */
export function AddSourceSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [mode, setMode] = useState<Mode>("note");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const { online, device } = useRuntime();
  const [progress, setProgress] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  const cloud = mode === "link" || mode === "search" || (mode === "photo" && device !== "ready");

  const done = () => {
    setTitle("");
    setText("");
    setError(null);
    setNote(null);
    setProgress("");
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
        if (!f) throw new Error(mode === "photo" ? "Choose a photo first." : "Choose a file first.");
        const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
        if (mode === "photo") {
          if (f.size > 25_000_000) throw new Error("That photo is over 25 MB.");
          await addPhoto(f);
          setNote("It is being read in the Jobs tray, so you can close this.");
        } else if (isPdf) {
          if (f.size > 50_000_000) throw new Error("That PDF is over 50 MB.");
          await addPdf(f);
          setNote("It is being read in the Jobs tray, so you can close this.");
        } else {
          if (!/\.(txt|md|markdown)$/i.test(f.name) && !f.type.startsWith("text/")) throw new Error("Choose a text file (.txt or .md) or a PDF.");
          if (f.size > 5_000_000) throw new Error("That file is over 5 MB.");
          await addFile(f);
        }
        if (isPdf || mode === "photo") {
          // Say where it went for a moment, then close.
          setBusy(false);
          setTimeout(done, 1400);
          return;
        }
      }
      done();
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") setError("Stopped.");
      else setError(e instanceof Error ? e.message : "That did not work.");
    } finally {
      stop.current = null;
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto">
        <SheetTitle className="font-serif text-h3">Add to your library</SheetTitle>
        <SheetDescription className="text-small text-ink-2">Indexed on this device, so you can ask across everything and get citations.</SheetDescription>
        <div role="tablist" aria-label="What to add" className="grid grid-cols-5 gap-1.5">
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
        {/* Every note is laid out in the same cell and only the current one is seen, so the box keeps one height for all modes. */}
        <div className="grid">
          {MODES.map((m) => {
            const shown = m.value === mode;
            const text = m.value === "photo" ? { ...m, where: device === "ready" ? "The model on this device reads the photo. It stays here." : "This device's model is not ready, so the cloud reads the photo." }.where : m.where;
            const toCloud = m.value === "link" || m.value === "search" || (m.value === "photo" && device !== "ready");
            return (
              <p key={m.value} aria-hidden={!shown} className={cn("col-start-1 row-start-1 rounded-control px-3 py-2 text-small", toCloud ? "bg-cloud-soft text-cloud" : "bg-device-soft text-device", !shown && "invisible")}>
                {text}
              </p>
            );
          })}
        </div>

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
            Text file or PDF
            <input ref={file} type="file" accept=".txt,.md,.markdown,.pdf,text/plain,text/markdown,application/pdf" className="rounded-control border border-dashed border-line p-3 text-small text-ink file:mr-3 file:h-9 pointer-coarse:file:h-11 file:cursor-pointer file:rounded-control file:border file:border-line file:bg-surface file:px-3 file:text-small file:text-ink hover:file:bg-surface-2" />
          </label>
        )}
        {mode === "photo" && (
          <label className="flex flex-col gap-1.5 text-small text-ink-2">
            Photo of a page or of notes
            <input ref={file} type="file" accept="image/*" className="rounded-control border border-dashed border-line p-4 text-body text-ink" />
          </label>
        )}
        {busy && progress && <p role="status" className="text-small text-ink-2">{progress}…</p>}
        {note && <p role="status" className="rounded-control bg-surface-2 px-3 py-2 text-small text-ink-2">Added. {note}</p>}

        {cloud && <OfflineNotice doing="Importing from the web" then="It will not run until you are back online; try again then (a failed one is in the Jobs tray)." />}
        {error &&
          (cloud && isCloudRefusal(error) ? (
            <CloudUnreachable works="Notes and files are added on this device without it." onRetry={() => void submit()} busy={busy} />
          ) : (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          ))}
        <div className="flex gap-2 self-start">
          <Button onClick={() => void submit()} disabled={busy || !!note}>
            {busy ? "Adding…" : "Add"}
          </Button>
          {busy && stop.current && (
            <Button variant="outline" onClick={() => stop.current?.abort()}>
              Stop
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
