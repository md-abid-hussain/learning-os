import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { CircleCheck, Download, Headphones, Trash2 } from "lucide-react";
import { hasAtLeast } from "@learning-os/schema";
import { getKernel } from "@/ai/runtime";
import { useAuth } from "@/auth/AuthProvider";
import { RunHint } from "@/components/ai/RunBadge";
import { PackBar } from "@/components/study/PackNav";
import { AudioPlayer, spoken } from "@/components/study/AudioPlayer";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { AUDIO_MESSAGE, AudioGenerationError, generateLesson, messageForAudio, type GenerateStep } from "@/audio/generate";
import { canEncodeOpus, encodeSpeech } from "@/audio/encode";
import { LENGTHS, type LessonLength } from "@/audio/script";
import { getAudioStore } from "@/audio/store";
import { fetchLessonFile, messageForRemote, removeLesson, shareLesson, useLessons, type LessonRow } from "@/audio/useLessons";
import { announce } from "@/lib/live";
import { useTitle } from "@/lib/useTitle";
import { isPackOnServer } from "@/sync/packOrigins";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { Page } from "../Page";
import { usePack } from "./PackLayout";
import type { AudioMode } from "@learning-os/schema";

const isOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;

const STEP_TEXT = (step: GenerateStep): string => {
  switch (step.name) {
    case "checking":
      return "Getting ready…";
    case "script":
      return "Writing the script…";
    case "speech":
      return step.of > 1 ? `Recording the voice, part ${Math.min(step.done + 1, step.of)} of ${step.of}…` : "Recording the voice…";
    case "compressing":
      return "Compressing the audio…";
    case "saving":
      return "Saving…";
  }
};

/**
 * Listen (S6.1). Learners play a pack's narrated lessons and two-teacher discussions with a transcript, and a lesson they have
 * played is kept on the device, so it plays offline. Playback runs no AI. Staff make the lessons here: the script is written by
 * the Kernel (on the device for a short section, in the cloud for a long one), spoken once by the speech model, compressed in
 * the browser and shared with the workspace, so every learner gets the same audio.
 */
export function Listen() {
  const { pack, stored, workspaceId } = usePack();
  const { workspace } = useWorkspace();
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const staff = hasAtLeast(workspace.role, "teacher");
  const [params, setParams] = useSearchParams();
  const lessons = useLessons(workspaceId, stored.packId);
  useTitle(`Listen · ${pack.title}`);

  const conceptFilter = params.get("concept");
  const rows = useMemo(() => (conceptFilter ? [...lessons.rows].sort((a, b) => Number(b.meta.conceptId === conceptFilter) - Number(a.meta.conceptId === conceptFilter)) : lessons.rows), [lessons.rows, conceptFilter]);
  const chosen = rows.find((r) => r.meta.lessonId === params.get("lesson")) ?? rows[0] ?? null;
  const select = (lessonId: string) => {
    const next = new URLSearchParams(params);
    next.set("lesson", lessonId);
    setParams(next, { replace: true });
  };

  return (
    <Page className="space-y-6">
      <PackBar />
      <header className="space-y-1">
        <p className="font-mono text-caption text-muted-foreground">{pack.title} · Listen</p>
        <h1 tabIndex={-1} className="font-display text-title-l font-semibold outline-none">
          {chosen ? chosen.meta.title : "Listen"}
        </h1>
        {chosen?.cached && (
          <p className="inline-flex items-center gap-1.5 text-caption text-success">
            <CircleCheck aria-hidden className="size-3.5" />
            Available offline · {spoken(chosen.meta.durationMs)}
          </p>
        )}
      </header>

      {lessons.status === "loading" ? (
        <div role="status" className="space-y-3">
          <p className="sr-only">Opening the lessons…</p>
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <>
          {chosen ? <Track row={chosen} uid={uid} /> : <NothingYet staff={staff} />}
          <TrackList rows={rows} chosenId={chosen?.meta.lessonId} onSelect={select} />
          {lessons.remote === "offline" && rows.length > 0 && <p className="text-caption text-muted-foreground">You're offline, so only lessons already on this device are listed.</p>}
          {staff && uid && <MakeLesson uid={uid} onMade={(id) => { lessons.reload(); select(id); }} rows={lessons.rows} onChanged={lessons.reload} />}
        </>
      )}
    </Page>
  );
}

function NothingYet({ staff }: { staff: boolean }) {
  return (
    <Empty className="rounded-lg border bg-card">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Headphones aria-hidden />
        </EmptyMedia>
        <h2 className="font-display text-title-m font-semibold">No audio lessons yet</h2>
        <EmptyDescription>{staff ? "Make one below: a narrated lesson, or a short talk between two teachers, for any concept of this pack." : "Your teacher hasn't added audio to this pack yet. When they do, it appears here, and you can keep it to listen offline."}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

/** The player for one lesson, or the way to get its audio. */
function Track({ row, uid }: { row: LessonRow; uid: string | null }) {
  const { meta, cached } = row;
  const [file, setFile] = useState<Uint8Array | null>(null);
  const [state, setState] = useState<{ phase: "idle" | "loading" | "error"; message?: string; fraction?: number }>({ phase: "idle" });
  const id = `${meta.workspaceId}~${meta.packId}~${meta.lessonId}`;

  useEffect(() => {
    let live = true;
    setFile(null);
    setState({ phase: "idle" });
    if (!cached) return;
    getAudioStore()
      .file(meta.workspaceId, meta.packId, meta.lessonId)
      .then((f) => live && setFile(f))
      .catch(() => live && setState({ phase: "error", message: "This lesson didn't load. Try again." }));
    return () => {
      live = false;
    };
    // `id` names the lesson; the other fields come from it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, cached]);

  const download = async () => {
    if (!uid) return;
    setState({ phase: "loading", fraction: 0 });
    try {
      const f = await fetchLessonFile(uid, meta, (fraction) => setState({ phase: "loading", fraction }));
      setFile(f);
      setState({ phase: "idle" });
      announce("Downloaded. This lesson now plays offline.");
    } catch (error) {
      setState({ phase: "error", message: messageForRemote(error) });
    }
  };

  if (file) return <AudioPlayer file={file} title={meta.title} lines={meta.lines} durationMs={meta.durationMs} />;
  return (
    <section aria-labelledby="track-title" className="space-y-3 rounded-lg border bg-card p-4">
      <h2 id="track-title" className="font-display text-title-s font-semibold">
        {meta.title}
      </h2>
      {cached && state.phase !== "error" ? (
        <p role="status" className="text-body text-muted-foreground">
          Opening the lesson…
        </p>
      ) : !isOnline() ? (
        <p className="text-body text-muted-foreground">Download this lesson when you're online to play it offline.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={download} disabled={state.phase === "loading" || !uid} className="pointer-coarse:h-11">
            {state.phase === "loading" ? <Spinner aria-hidden /> : <Download aria-hidden />}
            {state.phase === "loading" ? "Downloading…" : "Download to play offline"}
          </Button>
          <span className="text-caption text-muted-foreground">{spoken(meta.durationMs)} · about {Math.max(1, Math.round(meta.bytes / 1024))} KB</span>
        </div>
      )}
      {state.phase === "error" && (
        <p role="alert" className="text-body text-destructive">
          {state.message}
        </p>
      )}
    </section>
  );
}

function TrackList({ rows, chosenId, onSelect }: { rows: LessonRow[]; chosenId?: string; onSelect: (id: string) => void }) {
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="tracks-title" className="space-y-2">
      <h2 id="tracks-title" className="font-display text-title-s font-semibold">
        Audio in this pack
      </h2>
      <ul className="divide-y rounded-lg border bg-card">
        {rows.map((row) => (
          <li key={row.meta.lessonId}>
            <button
              type="button"
              onClick={() => onSelect(row.meta.lessonId)}
              aria-current={row.meta.lessonId === chosenId ? "true" : undefined}
              className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-11"
            >
              <span className="min-w-0 font-medium">{row.meta.title}</span>
              <span className="text-caption text-muted-foreground">
                {Math.max(1, Math.round(row.meta.durationMs / 60_000))} min · {row.cached ? "available offline" : "download to play offline"}
                {!row.shared && " · only on this device"}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const KIND_LABEL: Record<AudioMode, { label: string; hint: string }> = {
  narration: { label: "Narrated lesson", hint: "One teacher explains the concept." },
  discussion: { label: "Two-teacher discussion", hint: "Two teachers talk it through, with the questions a learner would ask." },
};

/** Staff: make a lesson for a concept. Everything is spoken once and shared, never made per learner. */
function MakeLesson({ uid, rows, onMade, onChanged }: { uid: string; rows: LessonRow[]; onMade: (lessonId: string) => void; onChanged: () => void }) {
  const { pack, stored, workspaceId } = usePack();
  const [params] = useSearchParams();
  const [conceptId, setConceptId] = useState(() => pack.concepts.find((c) => c.id === params.get("concept"))?.id ?? pack.concepts[0]?.id ?? "");
  const [mode, setMode] = useState<AudioMode>("narration");
  const [length, setLength] = useState<LessonLength>("short");
  const [step, setStep] = useState<GenerateStep | null>(null);
  const [message, setMessage] = useState<{ kind: "error" | "info"; text: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const concept = pack.concepts.find((c) => c.id === conceptId);
  const onServer = isPackOnServer(uid, workspaceId, stored.packId);
  const busy = step !== null;
  useEffect(() => () => controller.current?.abort(), []);

  const make = useCallback(async () => {
    const kernel = getKernel();
    if (!concept) return;
    if (!kernel) {
      setMessage({ kind: "error", text: "AI isn't set up in this build, so audio lessons can't be made here." });
      return;
    }
    controller.current = new AbortController();
    setMessage(null);
    try {
      const result = await generateLesson(
        { kernel, encode: encodeSpeech, canEncode: () => canEncodeOpus(), store: getAudioStore() },
        { workspaceId, packId: stored.packId, packVersion: stored.version, conceptId, concept, mode, length, language: pack.language, signal: controller.current.signal, onStep: setStep },
      );
      let text = "Saved on this device.";
      if (onServer) {
        setStep({ name: "saving" });
        try {
          await shareLesson(uid, result.meta);
          text = "Saved, and shared with this workspace: learners can play it now.";
        } catch (error) {
          text = `Saved on this device, but not shared yet. ${messageForRemote(error)}`;
        }
      } else {
        text = "Saved on this device. Publish the pack to a workspace, then share the lesson from the list, so learners can play it.";
      }
      setMessage({ kind: "info", text });
      announce("The audio lesson is ready.");
      onMade(result.meta.lessonId);
    } catch (error) {
      if (error instanceof AudioGenerationError && error.code === "stopped") setMessage({ kind: "info", text: AUDIO_MESSAGE.stopped });
      else setMessage({ kind: "error", text: messageForAudio(error) });
    } finally {
      setStep(null);
      controller.current = null;
    }
  }, [concept, conceptId, length, mode, onMade, onServer, pack.language, stored.packId, stored.version, uid, workspaceId]);

  const [working, setWorking] = useState<string | null>(null);
  const act = async (id: string, work: () => Promise<void>, done: string) => {
    setWorking(id);
    try {
      await work();
      setMessage({ kind: "info", text: done });
      onChanged();
    } catch (error) {
      setMessage({ kind: "error", text: messageForRemote(error) });
    } finally {
      setWorking(null);
    }
  };

  return (
    <section aria-labelledby="make-title" className="space-y-4 rounded-lg border bg-card p-4 min-[600px]:p-5">
      <div className="space-y-1">
        <h2 id="make-title" className="font-display text-title-s font-semibold">
          Make an audio lesson
        </h2>
        <p className="text-body text-muted-foreground">Made once and shared: every learner plays the same audio, so it uses the cloud once, not once per learner.</p>
      </div>

      <div className="grid gap-4 min-[600px]:grid-cols-2">
        <label className="space-y-1.5">
          <span className="text-caption font-medium">Concept</span>
          <select value={conceptId} onChange={(e) => setConceptId(e.target.value)} disabled={busy} className="block h-9 w-full rounded-md border bg-background px-3 text-body pointer-coarse:h-11">
            {pack.concepts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="text-caption font-medium">Length</span>
          <select value={length} onChange={(e) => setLength(e.target.value as LessonLength)} disabled={busy} className="block h-9 w-full rounded-md border bg-background px-3 text-body pointer-coarse:h-11">
            <option value="short">About {LENGTHS.short} minutes</option>
            <option value="standard">About {LENGTHS.standard} minutes</option>
          </select>
        </label>
      </div>

      <fieldset className="space-y-2" disabled={busy}>
        <legend className="text-caption font-medium">Kind</legend>
        {(Object.keys(KIND_LABEL) as AudioMode[]).map((kind) => (
          <label key={kind} className="flex items-start gap-3 rounded-md border p-3 pointer-coarse:min-h-11">
            <input type="radio" name="audio-kind" value={kind} checked={mode === kind} onChange={() => setMode(kind)} className="mt-1" />
            <span>
              <span className="block font-medium">{KIND_LABEL[kind].label}</span>
              <span className="block text-caption text-muted-foreground">{KIND_LABEL[kind].hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={make} disabled={busy || !concept} className="pointer-coarse:h-11">
          {busy ? <Spinner aria-hidden /> : <Headphones aria-hidden />}
          {busy ? "Making…" : "Make audio lesson"}
        </Button>
        {busy && (
          <Button type="button" variant="ghost" onClick={() => controller.current?.abort()} className="pointer-coarse:h-11">
            Stop
          </Button>
        )}
        <RunHint target="cloud" />
        {!isOnline() && <span className="text-caption text-muted-foreground">You're offline: connect to make a lesson.</span>}
      </div>
      <p role="status" className="min-h-5 text-body text-muted-foreground">
        {step ? STEP_TEXT(step) : null}
      </p>
      {message && (
        <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "text-body text-destructive" : "text-body"}>
          {message.text}
        </p>
      )}

      {rows.length > 0 && (
        <div className="space-y-2 border-t pt-4">
          <h3 className="text-caption font-medium">Manage</h3>
          <ul className="space-y-2">
            {rows.map((row) => (
              <li key={row.meta.lessonId} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 text-body">{row.meta.title}</span>
                <span className="flex gap-2">
                  {!row.shared && row.cached && onServer && (
                    <Button type="button" size="sm" variant="secondary" disabled={working !== null} onClick={() => act(row.meta.lessonId, () => shareLesson(uid, row.meta), "Shared with this workspace.")} className="pointer-coarse:h-11">
                      Share with learners
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="ghost" disabled={working !== null} aria-label={`Remove ${row.meta.title}`} onClick={() => act(row.meta.lessonId, () => removeLesson(uid, row), "Removed.")} className="pointer-coarse:h-11">
                    <Trash2 aria-hidden />
                    Remove
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
