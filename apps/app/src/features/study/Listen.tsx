import type { AudioMode } from "@learning-os/schema";
import { Cloud, Headphones, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ShimmerLines } from "@/components/fx";
import { Segmented } from "@/components/ui/segmented";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Chip } from "@/components/ui/chip";
import { AudioPlayer, spoken } from "@/features/audio/AudioPlayer";
import { canEncodeOpus, encodeSpeech } from "@/features/audio/lib/encode";
import { AudioGenerationError, generateLesson, messageForAudio, type GenerateStep } from "@/features/audio/lib/generate";
import { LOCAL_WORKSPACE, OVERVIEW_CONCEPT_ID } from "@/features/audio/lib/overview";
import { LENGTHS, type LessonLength } from "@/features/audio/lib/script";
import { getAudioStore, type LessonMeta } from "@/features/audio/lib/store";
import { STEP_TEXT } from "@/features/audio/lib/useOverviews";
import { announce } from "@/kernel/live";
import { trackedKernel } from "@/kernel/runtime";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { usePack } from "./PackLayout";

const KINDS: { value: AudioMode; label: string; hint: string }[] = [
  { value: "narration", label: "Narrated", hint: "One teacher explains it." },
  { value: "discussion", label: "Two voices", hint: "Two teachers talk it through." },
];

const LENGTH_OPTIONS = (Object.keys(LENGTHS) as LessonLength[]).map((l) => ({ value: l, label: `About ${LENGTHS[l]} min` }));

/**
 * Listen: audio lessons for this unit. A lesson is a script the Kernel writes from one concept (on the device for a short
 * section, in the cloud for a long one), spoken once by the cloud speech model, compressed in the browser and kept on this
 * device, so it plays offline. Playing runs no AI.
 */
export function Component() {
  const { pack } = usePack();
  useTitle(pack.title, usePack().courseTitle);
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<LessonMeta[] | null>(null);
  const [file, setFile] = useState<{ id: string; bytes: Uint8Array } | null>(null);
  const [step, setStep] = useState<GenerateStep | null>(null);
  const [message, setMessage] = useState<{ kind: "error" | "info"; text: string } | null>(null);
  const [conceptId, setConceptId] = useState(() => pack.concepts.find((c) => c.id === params.get("concept"))?.id ?? pack.concepts[0]?.id ?? "");
  const [mode, setMode] = useState<AudioMode>("narration");
  const [length, setLength] = useState<LessonLength>("short");
  const controller = useRef<AbortController | null>(null);
  const busy = step !== null;
  const concept = pack.concepts.find((c) => c.id === conceptId);

  const refresh = useCallback(async () => {
    const all = await getAudioStore().list(LOCAL_WORKSPACE, pack.id);
    setRows(all.filter((m) => m.conceptId !== OVERVIEW_CONCEPT_ID).sort((a, b) => b.createdAt - a.createdAt));
  }, [pack.id]);
  useEffect(() => {
    void refresh();
    return () => controller.current?.abort();
  }, [refresh]);

  const chosen = rows?.find((m) => m.lessonId === params.get("lesson")) ?? rows?.[0] ?? null;
  const chosenId = chosen?.lessonId;
  // The audio of the chosen lesson is read when it is chosen, never all at once.
  useEffect(() => {
    let live = true;
    setFile(null);
    if (!chosenId) return;
    void getAudioStore().file(LOCAL_WORKSPACE, pack.id, chosenId).then((bytes) => live && bytes && setFile({ id: chosenId, bytes }));
    return () => {
      live = false;
    };
  }, [chosenId, pack.id]);

  const select = (lessonId: string) => {
    const next = new URLSearchParams(params);
    next.set("lesson", lessonId);
    setParams(next, { replace: true });
  };

  const make = async () => {
    const kernel = trackedKernel();
    if (!concept) return;
    if (!kernel) return setMessage({ kind: "error", text: "AI is not set up in this build, so audio lessons cannot be made here." });
    controller.current = new AbortController();
    setMessage(null);
    try {
      const result = await generateLesson(
        { kernel, encode: encodeSpeech, canEncode: canEncodeOpus, store: getAudioStore() },
        { workspaceId: LOCAL_WORKSPACE, packId: pack.id, packVersion: 1, conceptId, concept, mode, length, language: pack.language, signal: controller.current.signal, onStep: setStep },
      );
      await refresh();
      select(result.meta.lessonId);
      setMessage({ kind: "info", text: "Saved on this device. It plays offline." });
      announce("The audio lesson is ready.");
    } catch (error) {
      if (error instanceof AudioGenerationError && error.code === "stopped") setMessage({ kind: "info", text: messageForAudio(error) });
      else setMessage({ kind: "error", text: messageForAudio(error) });
    } finally {
      setStep(null);
      controller.current = null;
    }
  };

  const [removing, setRemoving] = useState<LessonMeta | null>(null);
  const remove = async (m: LessonMeta) => {
    await getAudioStore().remove(LOCAL_WORKSPACE, pack.id, m.lessonId);
    await refresh();
    announce(`Removed ${m.title}.`);
  };

  return (
    <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-5">
      <header className="flex flex-col gap-1.5">
        <h1 className="text-h1 font-semibold tracking-[-0.02em]">{chosen ? chosen.title : "Listen"}</h1>
        {chosen && file ? (
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-ink-2">
            <span className="inline-flex items-center gap-[7px] whitespace-nowrap">
              <span aria-hidden="true" className="size-[7px] rounded-full bg-device" />
              On this device, plays offline
            </span>
            <span className="whitespace-nowrap">{spoken(chosen.durationMs)}</span>
          </p>
        ) : (
          !chosen && (
            <p className="text-small text-ink-2">
              One concept at a time. For a talk through a whole unit, open{" "}
              <Link to="/audio" className="underline underline-offset-2">
                Audio overview
              </Link>
              .
            </p>
          )
        )}
      </header>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-6">
          {rows === null ? (
            <ShimmerLines lines={3} />
          ) : chosen ? (
            file ? (
              <AudioPlayer file={file.bytes} title={chosen.title} lines={chosen.lines} durationMs={chosen.durationMs} />
            ) : (
              <ShimmerLines lines={2} />
            )
          ) : (
            <section className="flex items-start gap-3 rounded-[12px] border border-line px-4 py-3.5">
              <Headphones aria-hidden="true" strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-ink-2" />
              <div className="flex flex-col gap-0.5">
                <h2 className="text-body font-medium">No audio lessons yet</h2>
                <p className="text-small text-ink-2">Make one with one teacher or two.</p>
              </div>
            </section>
          )}

          {rows && rows.length > 1 && (
            <section aria-labelledby="tracks" className="flex flex-col gap-2.5">
              <h2 id="tracks" className="text-h3 font-semibold">
                Audio in this unit
              </h2>
              <ul className="overflow-hidden rounded-[12px] border border-line">
                {rows.map((m) => (
                  <li key={m.lessonId} className="flex items-center gap-1 pr-2 [&+&]:border-t [&+&]:border-line">
                    <button
                      type="button"
                      onClick={() => select(m.lessonId)}
                      aria-current={m.lessonId === chosenId ? "true" : undefined}
                      className="flex min-h-12 min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-0.5 py-2 pr-2 pl-4 text-left hover:bg-surface-2 aria-[current=true]:font-semibold"
                    >
                      <span className="min-w-0 truncate text-body">{m.title}</span>
                      <span className="shrink-0 text-caption font-normal text-ink-2">{Math.max(1, Math.round(m.durationMs / 60_000))} min</span>
                    </button>
                    <Button size="icon" variant="ghost" aria-label={`Remove ${m.title}`} onClick={() => setRemoving(m)} className="size-7 text-ink-2">
                      <Trash2 aria-hidden="true" strokeWidth={1.75} className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="flex min-w-0 flex-[1_1_260px] flex-col gap-2.5">
          <section aria-labelledby="make" className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 id="make" className="text-h3 font-semibold">
                Make an audio lesson
              </h2>
              <Chip tone="cloud" className="shrink-0">
                <Cloud aria-hidden="true" strokeWidth={1.75} className="size-3.5" /> Cloud
              </Chip>
            </div>
            <div className="flex flex-col gap-3.5 rounded-[12px] border border-line px-3.5 pt-3.5 pb-4">
              <p className="text-caption text-ink-2">Written from the unit, spoken once in the cloud, then kept on this device.</p>
              <label className="flex flex-col gap-1.5">
                <span className="text-caption font-medium">Concept</span>
                <select value={conceptId} onChange={(e) => setConceptId(e.target.value)} disabled={busy} className="h-8 w-full rounded-[8px] border border-line bg-surface px-2.5 text-small">
                  {pack.concepts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex flex-col gap-1.5">
                <span id="listen-voices" className="text-caption font-medium">
                  Voices
                </span>
                <Segmented size="sm" label="Voices" options={KINDS} value={mode} onChange={(v) => !busy && setMode(v)} className="flex w-full [&>button]:flex-1" />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-caption font-medium">Length</span>
                <Segmented size="sm" label="Length" options={LENGTH_OPTIONS} value={length} onChange={(v) => !busy && setLength(v)} className="flex w-full [&>button]:flex-1" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => void make()} disabled={busy || !concept}>
                  <Headphones aria-hidden="true" strokeWidth={1.75} /> {busy ? "Making…" : "Make audio lesson"}
                </Button>
                {busy && (
                  <Button variant="ghost" onClick={() => controller.current?.abort()}>
                    Stop
                  </Button>
                )}
              </div>
              {step && (
                <p role="status" className="text-small text-ink-2">
                  {STEP_TEXT(step)}
                </p>
              )}
              {message && (
                <p role={message.kind === "error" ? "alert" : "status"} className={cn("text-small", message.kind === "error" && "text-danger")}>
                  {message.text}
                </p>
              )}
            </div>
          </section>
        </aside>
      </div>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.title ?? "this lesson"}?`}
        body="The audio is deleted from this device. You can make it again, which uses the cloud."
        keep="Keep it"
        confirm="Remove"
        onConfirm={() => removing && void remove(removing)}
      />
    </div>
  );
}
