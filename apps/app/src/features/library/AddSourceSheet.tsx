import { Camera, FileText, Globe, Link2, NotebookPen } from "lucide-react";
import { useRef, useState } from "react";
import { SHEET, Segmented, SheetHead } from "@/agent/ui/parts";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { CloudUnreachable } from "@/components/ui/cloud-unreachable";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { isCloudRefusal } from "@/jobs/labels";
import { useRuntime } from "@/kernel/runtime";
import { cn } from "@/lib/utils";
import { addFile, addNote, addPdf, addPhoto, addSearch, addUrl, normaliseUrl } from "./lib/sources";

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
      <SheetContent hideClose className={cn(SHEET, "overflow-y-auto")}>
        <SheetHead title="Add to your library" description="Kept on this device. Ask across everything, with citations." />
        <Segmented
          label="What to add"
          value={mode}
          options={MODES.map((m) => ({ value: m.value, label: m.label }))}
          onChange={(m) => {
            setMode(m);
            setError(null);
          }}
          className="self-start"
        />
        {/* Every note is laid out in the same cell and only the current one is seen, so the box keeps one height for all modes. */}
        <div className="grid">
          {MODES.map((m) => {
            const shown = m.value === mode;
            const text = m.value === "photo" ? { ...m, where: device === "ready" ? "The model on this device reads the photo. It stays here." : "This device's model is not ready, so the cloud reads the photo." }.where : m.where;
            const toCloud = m.value === "link" || m.value === "search" || (m.value === "photo" && device !== "ready");
            return (
              <p key={m.value} aria-hidden={!shown} className={cn("col-start-1 row-start-1 rounded-[8px] px-3 py-2 text-small", toCloud ? "bg-cloud-soft text-cloud" : "bg-device-soft text-device", !shown && "invisible")}>
                {text}
              </p>
            );
          })}
        </div>

        {mode === "note" && (
          <>
            <label className="flex flex-col gap-1.5 text-small text-ink-2">
              Title
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className="h-10 rounded-[8px] border border-line bg-surface px-3 text-body text-ink" />
            </label>
            <label className="flex flex-col gap-1.5 text-small text-ink-2">
              Text
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} className="resize-y rounded-[8px] border border-line bg-surface p-3 text-body text-ink" />
            </label>
          </>
        )}
        {mode === "link" && (
          <>
            <label className="flex flex-col gap-1.5 text-small text-ink-2">
              Web address
              <input value={text} onChange={(e) => setText(e.target.value)} inputMode="url" placeholder="https://" className="h-10 min-w-0 rounded-[8px] border border-line bg-surface px-3 text-body text-ink" />
            </label>
            <LinkPreview address={text} />
          </>
        )}
        {mode === "search" && (
          <label className="flex flex-col gap-1.5 text-small text-ink-2">
            What to look up
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="for example: how B-trees stay balanced" className="h-10 rounded-[8px] border border-line bg-surface px-3 text-body text-ink" />
          </label>
        )}
        {mode === "file" && (
          <label className="flex flex-col gap-1.5 text-small text-ink-2">
            Text file or PDF
            <input ref={file} type="file" accept=".txt,.md,.markdown,.pdf,text/plain,text/markdown,application/pdf" className="rounded-[8px] border border-dashed border-line p-3 text-small text-ink file:mr-3 file:h-9 pointer-coarse:file:h-11 file:cursor-pointer file:rounded-[8px] file:border file:border-line file:bg-surface file:px-3 file:text-small file:text-ink hover:file:bg-surface-2" />
          </label>
        )}
        {mode === "photo" && (
          <label className="flex flex-col gap-1.5 text-small text-ink-2">
            Photo of a page or of notes
            <input ref={file} type="file" accept="image/*" className="rounded-[8px] border border-dashed border-line p-4 text-body text-ink" />
          </label>
        )}
        {busy && progress && <p role="status" className="text-small text-ink-2">{progress}…</p>}
        {note && <p role="status" className="rounded-[8px] bg-surface-2 px-3 py-2 text-small text-ink-2">Added. {note}</p>}

        {cloud && <OfflineNotice doing="Importing from the web" then="It waits and runs when you are back online (see the Jobs tray)." />}
        {error &&
          (cloud && isCloudRefusal(error) ? (
            <CloudUnreachable works="Notes and files are added on this device without it." onRetry={() => void submit()} busy={busy} />
          ) : (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          ))}
        <div className="flex gap-2 self-start">
          <button type="button" onClick={() => void submit()} disabled={busy || !!note} className="h-8 rounded-[8px] bg-ink px-3 text-small font-medium text-surface hover:bg-ink/90 disabled:opacity-50">
            {busy ? "Adding" : "Add"}
          </button>
          {busy && stop.current && (
            <button type="button" onClick={() => stop.current?.abort()} className="h-8 rounded-[8px] border border-line bg-surface px-3 text-small font-medium hover:bg-surface-2">
              Stop
            </button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** What the address points at, read from the address alone: nothing is fetched until Add. */
function LinkPreview({ address }: { address: string }) {
  const url = normaliseUrl(address);
  if (!url) return null;
  const { hostname, pathname, search } = new URL(url);
  const path = `${pathname}${search}`;
  return (
    <div role="group" aria-label="Link preview" className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[12px] border border-line px-4 py-3">
      <span className="flex min-w-0 flex-[1_1_220px] items-center gap-3">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-surface-2 text-ink-2">
          <Globe className="size-4" strokeWidth={1.75} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-body font-medium">{hostname.replace(/^www\./, "")}</span>
          {path !== "/" && <span className="truncate text-caption text-ink-2">{path}</span>}
        </span>
      </span>
      <span className="ml-auto whitespace-nowrap text-caption text-ink-2">Web page</span>
    </div>
  );
}
