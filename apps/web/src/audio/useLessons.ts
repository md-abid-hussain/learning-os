import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { getServices } from "@/firebase";
import { isPackOnServer } from "@/sync/packOrigins";
import { AudioRemoteError, deleteRemoteLesson, downloadLesson, listRemoteLessons, publishLesson, type AudioRemoteDeps, type AudioRemoteErrorCode } from "./remote";
import { getAudioStore, type LessonMeta } from "./store";

/** One lesson of a pack as the Listen screen sees it. */
export interface LessonRow {
  meta: LessonMeta;
  /** The audio is on this device, so it plays with the network off. */
  cached: boolean;
  /** The server has it (so learners can get it). False for a lesson only this device has. */
  shared: boolean;
}

/** What is known about the server's list: `none` when this pack has no home there, so there is nothing to ask. */
export type RemoteState = "none" | "loading" | "ok" | "offline" | "denied";

export const AUDIO_REMOTE_MESSAGE: Record<AudioRemoteErrorCode, string> = {
  offline: "You're offline, or the server didn't answer. Lessons on this device still play. Try again when you're back online.",
  denied: "Your account can't do this in this workspace.",
  invalid: "This lesson doesn't fit what the workspace accepts.",
  corrupt: "This lesson didn't check out when it was downloaded, so it wasn't saved. Try again.",
  missing: "That lesson isn't on the server any more.",
};
export const messageForRemote = (error: unknown): string => AUDIO_REMOTE_MESSAGE[error instanceof AudioRemoteError ? error.code : "offline"];

const online = () => typeof navigator === "undefined" || navigator.onLine !== false;

/** Merge what this device has with what the server lists. The server's description wins; `cached` says whether the audio is here. */
export function mergeLessons(local: readonly LessonMeta[], remote: readonly LessonMeta[] | null): LessonRow[] {
  const rows = new Map<string, LessonRow>();
  for (const meta of local) rows.set(meta.lessonId, { meta, cached: true, shared: meta.localOnly !== true });
  for (const meta of remote ?? []) {
    const here = rows.get(meta.lessonId);
    rows.set(meta.lessonId, { meta: here ? { ...here.meta, ...meta, localOnly: false } : meta, cached: here !== undefined, shared: true });
  }
  return [...rows.values()].sort((a, b) => b.meta.createdAt - a.meta.createdAt || a.meta.lessonId.localeCompare(b.meta.lessonId));
}

export function useLessons(workspaceId: string, packId: string) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [state, setState] = useState<{ key: string; status: "loading" | "ready"; rows: LessonRow[]; remote: RemoteState }>({ key: "", status: "loading", rows: [], remote: "none" });
  const [tick, setTick] = useState(0);
  const key = `${uid}:${workspaceId}:${packId}`;

  useEffect(() => {
    let live = true;
    (async () => {
      const local = await getAudioStore().list(workspaceId, packId).catch(() => [] as LessonMeta[]);
      const db = getServices()?.db;
      const onServer = uid !== null && db !== undefined && isPackOnServer(uid, workspaceId, packId);
      if (!live) return;
      if (!onServer || !online()) {
        setState({ key, status: "ready", rows: mergeLessons(local, null), remote: onServer ? "offline" : "none" });
        return;
      }
      // The device's own list is shown at once; the server's arrives after and fills in what is shared.
      setState({ key, status: "ready", rows: mergeLessons(local, null), remote: "loading" });
      try {
        const remote = await listRemoteLessons({ db, uid } as AudioRemoteDeps, workspaceId, packId);
        if (live) setState({ key, status: "ready", rows: mergeLessons(local, remote), remote: "ok" });
      } catch (error) {
        if (live) setState({ key, status: "ready", rows: mergeLessons(local, null), remote: error instanceof AudioRemoteError && error.code === "denied" ? "denied" : "offline" });
      }
    })();
    return () => {
      live = false;
    };
  }, [key, workspaceId, packId, uid, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { status: state.key === key ? state.status : ("loading" as const), rows: state.key === key ? state.rows : [], remote: state.key === key ? state.remote : ("none" as RemoteState), reload };
}

function remoteDeps(uid: string): AudioRemoteDeps {
  const db = getServices()?.db;
  if (!db) throw new AudioRemoteError("offline", "Firebase is not configured.");
  return { db, uid };
}

/** The audio of a lesson: from this device when it is here, else downloaded (a few document reads) and kept for next time. */
export async function fetchLessonFile(uid: string, meta: LessonMeta, onProgress?: (fraction: number) => void): Promise<Uint8Array> {
  const store = getAudioStore();
  const here = await store.file(meta.workspaceId, meta.packId, meta.lessonId);
  if (here) return here;
  const file = await downloadLesson(remoteDeps(uid), meta, onProgress);
  await store.put({ ...meta, localOnly: false }, file).catch(() => {
    // Not being able to keep it on this device must not stop it playing now.
  });
  return file;
}

/** Share a lesson made on this device with the workspace, so its learners can play it. */
export async function shareLesson(uid: string, meta: LessonMeta): Promise<void> {
  const store = getAudioStore();
  const file = await store.file(meta.workspaceId, meta.packId, meta.lessonId);
  if (!file) throw new AudioRemoteError("missing", "That lesson's audio is not on this device.");
  await publishLesson(remoteDeps(uid), meta, file);
  await store.setLocalOnly(meta.workspaceId, meta.packId, meta.lessonId, false);
}

/** Remove a lesson from this device and, when it was shared, from the workspace. */
export async function removeLesson(uid: string, row: LessonRow): Promise<void> {
  const { meta } = row;
  if (row.shared) await deleteRemoteLesson(remoteDeps(uid), meta.workspaceId, meta.packId, meta.lessonId);
  await getAudioStore().remove(meta.workspaceId, meta.packId, meta.lessonId);
}
