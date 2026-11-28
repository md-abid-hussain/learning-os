import type { AudioMode } from "@learning-os/schema";
import { Headphones, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Reveal, ShimmerLines } from "@/components/fx";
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

const pill = (on: boolean) => cn("inline-flex h-9 items-center rounded-full border px-3.5 text-small font-medium transition-colors disabled:opacity-50", on ? "border-cloud bg-cloud-soft text-cloud" : "border-line hover:bg-surface-2");
const card = "rounded-card border border-line bg-surface p-4 shadow-card";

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
    <div className="flex max-w-[760px] flex-col gap-5">
      <Reveal as="header" className="flex flex-col gap-1">
        <p className="text-caption uppercase tracking-[0.08em] text-ink-2">{pack.title} · Listen</p>
        <h1 className="font-serif text-h2">{chosen ? chosen.title : "Listen"}</h1>
        {chosen && file && <p className="text-small text-ink-2">On this device, plays offline · {spoken(chosen.durationMs)}</p>}
        {!chosen && (
          <p className="text-small text-ink-2">
            One concept at a time. For a talk through a whole unit, open <Link to="/audio" className="underline underline-offset-2">Audio overview</Link>.
          </p>
        )}
      </Reveal>

      {rows === null ? (
        <ShimmerLines lines={3} />
      ) : chosen ? (
        file ? (
          <AudioPlayer file={file.bytes} title={chosen.title} lines={chosen.lines} durationMs={chosen.durationMs} />
        ) : (
          <ShimmerLines lines={2} />
        )
      ) : (
        <section className={cn(card, "flex items-start gap-3")}>
          <Headphones aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-2" />
          <div>
            <h2 className="text-body font-medium">No audio lessons yet</h2>
            <p className="text-small text-ink-2">Make one below, with one teacher or two.</p>
          </div>
        </section>
      )}

      {rows && rows.length > 1 && (
        <section aria-labelledby="tracks" className="flex flex-col gap-2">
          <h2 id="tracks" className="font-serif text-h3">
            Audio in this unit
          </h2>
          <ul className="divide-y divide-line rounded-card border border-line bg-surface">
            {rows.map((m) => (
              <li key={m.lessonId} className="flex items-center gap-2 pr-2">
                <button type="button" onClick={() => select(m.lessonId)} aria-current={m.lessonId === chosenId ? "true" : undefined} className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 px-4 py-2 text-left text-small hover:bg-surface-2 aria-[current=true]:font-medium">
                  <span className="min-w-0">{m.title}</span>
                  <span className="text-caption text-ink-2">{Math.max(1, Math.round(m.durationMs / 60_000))} min</span>
                </button>
                <Button size="icon" variant="ghost" aria-label={`Remove ${m.title}`} onClick={() => setRemoving(m)} className="size-9">
                  <Trash2 aria-hidden="true" className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="make" className={cn(card, "flex flex-col gap-4")}>
        <div>
          <h2 id="make" className="font-serif text-h3">
            Make an audio lesson
          </h2>
          <p className="text-small text-ink-2">Written from the unit&apos;s own words, spoken once by the cloud, then kept here.</p>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-caption font-medium">Concept</span>
          <select value={conceptId} onChange={(e) => setConceptId(e.target.value)} disabled={busy} className="h-10 rounded-control border border-line bg-paper px-3 text-small">
            {pack.concepts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
        <div role="radiogroup" aria-label="Kind" className="flex flex-wrap gap-1.5">
          {KINDS.map((k) => (
            <button key={k.value} type="button" role="radio" aria-checked={mode === k.value} disabled={busy} title={k.hint} onClick={() => setMode(k.value)} className={pill(mode === k.value)}>
              {k.label}
            </button>
          ))}
          <span className="mx-1 w-px self-stretch bg-line" aria-hidden="true" />
          {(Object.keys(LENGTHS) as LessonLength[]).map((l) => (
            <button key={l} type="button" role="radio" aria-checked={length === l} disabled={busy} onClick={() => setLength(l)} className={pill(length === l)}>
              About {LENGTHS[l]} min
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={() => void make()} disabled={busy || !concept}>
            <Headphones aria-hidden="true" className="size-4" /> {busy ? "Making…" : "Make audio lesson"}
          </Button>
          {busy && (
            <Button size="sm" variant="ghost" onClick={() => controller.current?.abort()}>
              Stop
            </Button>
          )}
          <Chip tone="cloud">Cloud</Chip>
        </div>
        <p role="status" className="min-h-5 text-small text-ink-2">
          {step ? STEP_TEXT(step) : null}
        </p>
        {message && (
          <p role={message.kind === "error" ? "alert" : "status"} className={cn("text-small", message.kind === "error" && "text-danger")}>
            {message.text}
          </p>
        )}
      </section>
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
