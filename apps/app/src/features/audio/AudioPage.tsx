import { CloudUnreachable } from "@/components/ui/cloud-unreachable";
import { Headphones, Square, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { useLiveQuery } from "dexie-react-hooks";
import type { AudioMode } from "@learning-os/schema";
import { Reveal, ShimmerLines } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { db } from "@/data/db";
import { useAllPacks } from "@/features/study/lib/usePacks";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { AudioPlayer, spoken } from "./AudioPlayer";
import { LOCAL_WORKSPACE } from "./lib/overview";
import { LENGTHS, type LessonLength } from "./lib/script";
import { getAudioStore } from "./lib/store";
import { useOverviews } from "./lib/useOverviews";

const pill = (on: boolean) => cn("inline-flex h-9 items-center rounded-full border px-3.5 text-small font-medium transition-colors disabled:opacity-50", on ? "border-cloud bg-cloud-soft text-cloud" : "border-line hover:bg-surface-2");

/** The audio overview of each unit of a course (or of every course): a two-voice conversation, made once, kept on this device. Units are the chapters; "Play all" goes through them in order. */
export function Component() {
  const { courseId } = useParams();
  const course = useLiveQuery(async () => (courseId ? ((await db.courses.get(courseId)) ?? null) : null), [courseId]);
  const all = useAllPacks();
  useTitle(course ? `Audio · ${course.title}` : "Audio");
  const units = (all ?? []).filter((u) => !courseId || u.row.courseId === courseId);
  // What "Make overview" makes: two voices or one narrator, about 2 or 4 minutes. Each kind is kept on its own per unit.
  const [mode, setMode] = useState<AudioMode>("discussion");
  const [length, setLength] = useState<LessonLength>("standard");
  const overviews = useOverviews(units.map((u) => u.pack), mode, length);
  const [openId, setOpenId] = useState<string | null>(null);
  const [queue, setQueue] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<{ id: string; title: string } | null>(null);
  const [file, setFile] = useState<{ id: string; bytes: Uint8Array } | null>(null);

  // The audio of the open chapter is read when it is opened, never all at once.
  const open = openId ? overviews.saved[openId] : undefined;
  useEffect(() => {
    let live = true;
    setFile(null);
    if (!openId || !open) return;
    void getAudioStore().file(LOCAL_WORKSPACE, openId, open.lessonId).then((bytes) => live && bytes && setFile({ id: openId, bytes }));
    return () => {
      live = false;
    };
  }, [openId, open?.lessonId]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = units.filter((u) => overviews.saved[u.pack.id]);
  const playAll = () => {
    const ids = ready.map((u) => u.pack.id);
    setQueue(ids.slice(1));
    setOpenId(ids[0] ?? null);
  };
  const next = () => {
    const [head, ...rest] = queue;
    setQueue(rest);
    if (head) setOpenId(head);
  };

  if (all === undefined) return <ShimmerLines lines={4} />;
  return (
    <div className="mx-auto flex max-w-[820px] flex-col gap-6">
      <Reveal as="header" className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-h2">Audio overview</h1>
          <p className="text-small text-ink-2">
            A talk through a whole unit, from what the unit says. {courseId ? <Link to={`/course/${courseId}`} className="underline underline-offset-2">{course?.title ?? "Course"}</Link> : "For one concept, open a unit and choose Listen."}
          </p>
        </div>
        <div role="radiogroup" aria-label="Kind and length" className="flex w-full flex-wrap items-center gap-1.5">
          {([["narration", "Narrated"], ["discussion", "Two voices"]] as const).map(([value, label]) => (
            <button key={value} type="button" role="radio" aria-checked={mode === value} disabled={overviews.making !== null} onClick={() => { setOpenId(null); setQueue([]); setMode(value); }} className={pill(mode === value)}>
              {label}
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
          {(Object.keys(LENGTHS) as LessonLength[]).map((l) => (
            <button key={l} type="button" role="radio" aria-checked={length === l} disabled={overviews.making !== null} onClick={() => setLength(l)} className={pill(length === l)}>
              About {LENGTHS[l]} min
            </button>
          ))}
        </div>
        {ready.length > 1 && (
          <Button size="sm" onClick={playAll}>
            <Headphones aria-hidden className="size-4" /> Play all
          </Button>
        )}
      </Reveal>

      {units.length === 0 ? (
        <p className="text-body text-ink-2">No built units yet. Build a unit first, then come back to listen to it.</p>
      ) : (
        <ol className="flex flex-col gap-2.5">
          {units.map((u, i) => {
            const saved = overviews.saved[u.pack.id];
            const making = overviews.making?.packId === u.pack.id ? overviews.making : null;
            const error = overviews.error?.packId === u.pack.id ? overviews.error : null;
            const isOpen = openId === u.pack.id;
            return (
              <li key={u.pack.id} className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="w-6 font-mono text-mono text-ink-2" aria-hidden="true">{i + 1}</span>
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="text-body font-medium">{u.pack.title}</div>
                    <div className="text-small text-ink-2">{making ? making.step : saved ? `${spoken(saved.durationMs)} · on this device` : "Not made yet"}</div>
                  </div>
                  {making ? (
                    <Button variant="outline" size="sm" onClick={overviews.stop}>
                      <Square aria-hidden className="size-4" /> Stop
                    </Button>
                  ) : saved ? (
                    <>
                      <Button size="sm" variant={isOpen ? "outline" : "default"} onClick={() => { setQueue([]); setOpenId(isOpen ? null : u.pack.id); }}>
                        {isOpen ? "Close" : "Listen"}
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Delete the overview of ${u.pack.title}`} onClick={() => setDeleting({ id: u.pack.id, title: u.pack.title })}>
                        <Trash2 aria-hidden className="size-4" />
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" disabled={overviews.making !== null} onClick={() => void overviews.make(u.pack)}>
                      Make overview
                    </Button>
                  )}
                </div>
                {error && (error.cloud ? <CloudUnreachable works="Overviews you already made still play on this device." onRetry={() => void overviews.make(u.pack)} busy={overviews.making !== null} /> : <p role="alert" className="text-small text-danger">{error.message}</p>)}
                {isOpen && saved && (file?.id === u.pack.id ? <AudioPlayer file={file.bytes} title={saved.title} lines={saved.lines} durationMs={saved.durationMs} autoPlay={queue.length > 0 || undefined} onEnded={next} /> : <ShimmerLines lines={2} />)}
              </li>
            );
          })}
        </ol>
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete the overview of ${deleting?.title ?? "this unit"}?`}
        body="The audio is deleted from this device. You can make it again, which uses the cloud."
        keep="Keep it"
        confirm="Delete"
        onConfirm={() => {
          if (!deleting) return;
          if (openId === deleting.id) setOpenId(null);
          void overviews.remove(deleting.id);
        }}
      />
    </div>
  );
}
