import { CloudUnreachable } from "@/components/ui/cloud-unreachable";
import { Play, Square, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { useLiveQuery } from "dexie-react-hooks";
import type { AudioMode } from "@learning-os/schema";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { db } from "@/data/db";
import { useAllPacks } from "@/features/study/lib/usePacks";
import { useTitle } from "@/lib/useTitle";
import { AudioPlayer, spoken } from "./AudioPlayer";
import { LOCAL_WORKSPACE } from "./lib/overview";
import { LENGTHS, type LessonLength } from "./lib/script";
import { getAudioStore } from "./lib/store";
import { useOverviews } from "./lib/useOverviews";

/** The audio overview of each unit of a course (or of every course): a two-voice conversation, made once, kept on this device. Units are the chapters; "Play all" goes through them in order. */
export function Component() {
  const { courseId } = useParams();
  const course = useLiveQuery(async () => (courseId ? ((await db.courses.get(courseId)) ?? null) : null), [courseId]);
  const all = useAllPacks();
  useTitle(course ? `Audio, ${course.title}` : "Audio");
  const units = (all ?? []).filter((u) => !courseId || u.row.courseId === courseId);
  // What "Make overview" makes: two voices or one narrator, about 2 or 4 minutes. Each kind is kept on its own per unit.
  const [mode, setMode] = useState<AudioMode>("discussion");
  const [length, setLength] = useState<LessonLength>("standard");
  const overviews = useOverviews(units.map((u) => u.pack), mode, length);
  // Two voices did not work and the overview was made narrated: show that kind, where it now is.
  const fellBackTo = overviews.fellBack?.packId ?? null;
  useEffect(() => {
    if (fellBackTo) setMode("narration");
  }, [fellBackTo]);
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

  if (all === undefined) return <p className="text-small text-ink-2">Loading…</p>;
  return (
    <div className="mx-auto flex max-w-[880px] flex-col gap-5">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
          <h1 className="text-h1">Audio overview</h1>
          <p className="text-small text-ink-2">
            {courseId ? (
              <>
                Talks through each unit of{" "}
                <Link to={`/course/${courseId}`} className="text-ink underline decoration-ink-2/50 underline-offset-2">
                  {course?.title ?? "this course"}
                </Link>
                , made from what the unit says.
              </>
            ) : (
              "Talks through each unit, made from what the unit says. For one concept, open a unit and choose Listen."
            )}
          </p>
        </div>
        {ready.length > 1 && (
          <Button onClick={playAll}>
            <Play aria-hidden /> Play all
          </Button>
        )}
      </header>

      <div className={overviews.making !== null ? "pointer-events-none flex flex-wrap items-center gap-2 opacity-50" : "flex flex-wrap items-center gap-2"} aria-disabled={overviews.making !== null}>
        <Segmented<AudioMode>
          label="Kind"
          value={mode}
          onChange={(value) => {
            setOpenId(null);
            setQueue([]);
            setMode(value);
          }}
          options={[
            { value: "narration", label: "Narrated" },
            { value: "discussion", label: "Two voices" },
          ]}
        />
        <Segmented<LessonLength> label="Length" value={length} onChange={setLength} options={(Object.keys(LENGTHS) as LessonLength[]).map((l) => ({ value: l, label: `About ${LENGTHS[l]} min` }))} />
      </div>

      {units.length === 0 ? (
        <p className="text-body text-ink-2">No built units yet. Build a unit first, then come back to listen to it.</p>
      ) : (
        <ol aria-label="Units" className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
          {units.map((u, i) => {
            const saved = overviews.saved[u.pack.id];
            const making = overviews.making?.packId === u.pack.id ? overviews.making : null;
            const error = overviews.error?.packId === u.pack.id ? overviews.error : null;
            const isOpen = openId === u.pack.id;
            return (
              <li key={u.pack.id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 py-3 pl-4 pr-3.5">
                <span className="w-[18px] shrink-0 text-small tabular-nums text-ink-2" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="flex min-w-0 flex-[1_1_220px] flex-col gap-0.5">
                  <span className="truncate text-body font-medium">{u.pack.title}</span>
                  <span className="truncate text-caption text-ink-2">{making ? making.step : saved ? `${spoken(saved.durationMs)}, on this device` : "Not made yet"}</span>
                </span>
                <span className="ml-auto flex items-center gap-1">
                  {making ? (
                    <Button variant="outline" size="sm" onClick={overviews.stop}>
                      <Square aria-hidden /> Stop
                    </Button>
                  ) : saved ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-expanded={isOpen}
                        className={isOpen ? "bg-surface-2" : undefined}
                        onClick={() => {
                          setQueue([]);
                          setOpenId(isOpen ? null : u.pack.id);
                        }}
                      >
                        {isOpen ? "Close" : "Listen"}
                      </Button>
                      <Button size="icon" variant="ghost" className="size-7" aria-label={`Delete the overview of ${u.pack.title}`} onClick={() => setDeleting({ id: u.pack.id, title: u.pack.title })}>
                        <Trash2 aria-hidden />
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" disabled={overviews.making !== null} onClick={() => void overviews.make(u.pack)}>
                      Make overview
                    </Button>
                  )}
                </span>
                {error && (
                  <div className="min-w-0 flex-[1_1_100%] pl-[34px]">
                    {error.cloud ? (
                      <CloudUnreachable works="Overviews you already made still play on this device." onRetry={() => void overviews.make(u.pack)} busy={overviews.making !== null} />
                    ) : (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <p role="alert" className="text-small text-danger">{error.message}</p>
                        {error.tryNarrated && (
                          <Button size="sm" variant="outline" onClick={() => setMode("narration")}>
                            Try narrated
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {overviews.fellBack?.packId === u.pack.id && !making && (
                  <p role="status" className="min-w-0 flex-[1_1_100%] pl-[34px] text-caption text-ink-2">
                    Two voices didn't work for this unit, so it is narrated.
                  </p>
                )}
                {isOpen && saved && (
                  <div className="min-w-0 flex-[1_1_100%] border-t border-line pb-0.5 pl-[34px] pt-3">
                    {file?.id === u.pack.id ? <AudioPlayer file={file.bytes} title={saved.title} lines={saved.lines} durationMs={saved.durationMs} autoPlay={queue.length > 0 || undefined} onEnded={next} /> : <p className="text-small text-ink-2">Loading…</p>}
                  </div>
                )}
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
