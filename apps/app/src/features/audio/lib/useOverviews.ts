import { useCallback, useEffect, useRef, useState } from "react";
import type { Pack } from "@learning-os/schema";
import { announce } from "@/kernel/live";
import { trackedKernel } from "@/kernel/runtime";
import { canEncodeOpus, encodeSpeech } from "./encode";
import { AudioGenerationError, generateLesson, messageForAudio, type GenerateStep } from "./generate";
import type { AudioMode } from "@learning-os/schema";
import { LOCAL_WORKSPACE, OVERVIEW_CONCEPT_ID, overviewSource } from "./overview";
import type { LessonLength } from "./script";
import { getAudioStore, type LessonMeta } from "./store";

export const STEP_TEXT = (step: GenerateStep): string => {
  switch (step.name) {
    case "checking":
      return "Getting ready…";
    case "script":
      return "Writing the script…";
    case "speech":
      return step.of > 1 ? `Voices, part ${Math.min(step.done + 1, step.of)} of ${step.of}…` : "Recording the voices…";
    case "compressing":
      return "Compressing…";
    case "saving":
      return "Saving…";
  }
};

export interface OverviewState {
  /** The saved overview of each unit, by pack id. */
  saved: Record<string, LessonMeta | undefined>;
  /** The unit being made now, and where it is. */
  making: { packId: string; step: string } | null;
  /** The last failure, in words for the person. */
  error: { packId: string; message: string; /** The cloud did not do it (offline, busy, refused, over its allowance). */ cloud?: boolean } | null;
}

/** Saved overviews of some units and the way to make one. Everything is on this device; making one is the only network step. */
export function useOverviews(packs: readonly Pack[], mode: AudioMode = "discussion", length: LessonLength = "standard") {
  const [state, setState] = useState<OverviewState>({ saved: {}, making: null, error: null });
  const abort = useRef<AbortController | null>(null);
  const ids = packs.map((p) => p.id).join(",");

  const refresh = useCallback(async () => {
    const store = getAudioStore();
    const entries = await Promise.all(ids.split(",").filter(Boolean).map(async (id) => [id, (await store.list(LOCAL_WORKSPACE, id)).find((m) => m.conceptId === OVERVIEW_CONCEPT_ID && m.mode === mode)] as const));
    setState((s) => ({ ...s, saved: Object.fromEntries(entries) }));
  }, [ids, mode]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const make = useCallback(
    async (pack: Pack) => {
      const kernel = trackedKernel();
      if (!kernel) {
        setState((s) => ({ ...s, error: { packId: pack.id, message: "The AI service isn't set up in this build." } }));
        return;
      }
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setState((s) => ({ ...s, error: null, making: { packId: pack.id, step: STEP_TEXT({ name: "checking" }) } }));
      try {
        const store = getAudioStore();
        const result = await generateLesson(
          { kernel, encode: encodeSpeech, canEncode: canEncodeOpus, store },
          {
            workspaceId: LOCAL_WORKSPACE,
            packId: pack.id,
            packVersion: 1,
            conceptId: OVERVIEW_CONCEPT_ID,
            concept: overviewSource(pack),
            mode,
            length,
            language: pack.language,
            signal: controller.signal,
            onStep: (step) => setState((s) => ({ ...s, making: { packId: pack.id, step: STEP_TEXT(step) } })),
          },
        );
        // One overview per unit and kind: the older one of the same kind is replaced.
        for (const old of await store.list(LOCAL_WORKSPACE, pack.id)) if (old.conceptId === OVERVIEW_CONCEPT_ID && old.mode === mode && old.lessonId !== result.meta.lessonId) await store.remove(LOCAL_WORKSPACE, pack.id, old.lessonId);
        announce(`Audio overview of ${pack.title} is ready.`);
        await refresh();
        setState((s) => ({ ...s, making: null }));
      } catch (error) {
        if (!(error instanceof AudioGenerationError && error.code === "stopped")) console.warn("audio overview failed", error instanceof AudioGenerationError ? error.code : "", error instanceof Error ? (error.cause ?? error) : error);
        const message = error instanceof AudioGenerationError && error.code === "stopped" ? "" : messageForAudio(error);
        const cloud = error instanceof AudioGenerationError && ["offline", "limit", "tts-unavailable", "tts-busy"].includes(error.code);
        setState((s) => ({ ...s, making: null, error: message ? { packId: pack.id, message, cloud } : null }));
      }
    },
    [refresh, mode, length],
  );

  const stop = useCallback(() => abort.current?.abort(), []);
  const remove = useCallback(
    async (packId: string) => {
      const store = getAudioStore();
      for (const m of await store.list(LOCAL_WORKSPACE, packId)) if (m.conceptId === OVERVIEW_CONCEPT_ID && m.mode === mode) await store.remove(LOCAL_WORKSPACE, packId, m.lessonId);
      await refresh();
    },
    [refresh, mode],
  );
  return { ...state, make, stop, remove };
}
