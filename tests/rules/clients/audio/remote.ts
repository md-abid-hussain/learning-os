import { Bytes, collection, doc, getDocsFromServer, serverTimestamp, writeBatch, type Firestore } from "firebase/firestore";
import { AudioChunkDocSchema, AudioLessonDocSchema } from "@learning-os/schema";
import { AudioChunkError, joinAudio, splitAudio } from "./chunks";
import type { LessonMeta } from "./store";

/*
 * Audio lessons on the server: workspaces/{wid}/packs/{pid}/audio/{aid} and its chunks. Relative imports only, so the
 * emulator tests in tests/rules can load this file directly. Failures are `AudioRemoteError`s with a stable code; nothing
 * here shows text to a person.
 */

export type AudioRemoteErrorCode = "offline" | "denied" | "invalid" | "corrupt" | "missing";

export class AudioRemoteError extends Error {
  constructor(
    readonly code: AudioRemoteErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "AudioRemoteError";
  }
}

const DEFAULT_TIMEOUT_MS = 60_000;
const online = () => typeof navigator === "undefined" || navigator.onLine !== false;

function wrap(error: unknown): AudioRemoteError {
  if (error instanceof AudioRemoteError) return error;
  if (error instanceof AudioChunkError) return new AudioRemoteError(error.code === "too-long" ? "invalid" : "corrupt", error.message, { cause: error });
  const code = typeof error === "object" && error !== null ? (error as { code?: string }).code : undefined;
  if (code === "permission-denied") return new AudioRemoteError("denied", "The server refused this.", { cause: error });
  return new AudioRemoteError("offline", "The server could not be reached.", { cause: error });
}

function bounded<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new AudioRemoteError("offline", "The server did not answer in time.")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(wrap(error));
      },
    );
  });
}

export interface AudioRemoteDeps {
  db: Firestore;
  uid: string;
  timeoutMs?: number;
}

const lessonPath = (workspaceId: string, packId: string) => ["workspaces", workspaceId, "packs", packId, "audio"] as const;

/** Write a lesson and all its audio pieces in one commit, so a lesson is never visible without its audio. */
export async function publishLesson(deps: AudioRemoteDeps, meta: LessonMeta, file: Uint8Array): Promise<void> {
  if (!online()) throw new AudioRemoteError("offline", "Sharing needs a connection.");
  try {
    const { pieces, checksum } = await splitAudio(file);
    if (checksum !== meta.checksum || file.length !== meta.bytes) throw new AudioRemoteError("corrupt", "The audio does not match its description.");
    const lesson = {
      conceptId: meta.conceptId,
      packVersion: meta.packVersion,
      mode: meta.mode,
      title: meta.title,
      lines: meta.lines,
      durationMs: meta.durationMs,
      codec: "opus-ogg" as const,
      chunkCount: pieces.length,
      bytes: file.length,
      checksum,
      ...(meta.model ? { model: meta.model } : {}),
      createdBy: deps.uid,
      createdAt: serverTimestamp(),
    };
    if (!AudioLessonDocSchema.safeParse(lesson).success) throw new AudioRemoteError("invalid", "The lesson does not fit what the workspace accepts.");
    const batch = writeBatch(deps.db);
    batch.set(doc(deps.db, ...lessonPath(meta.workspaceId, meta.packId), meta.lessonId), lesson);
    for (const piece of pieces) {
      const chunk = { index: piece.index, payload: Bytes.fromUint8Array(piece.payload), bytes: piece.bytes, checksum: piece.checksum, createdAt: serverTimestamp() };
      if (!AudioChunkDocSchema.safeParse(chunk).success) throw new AudioRemoteError("invalid", "An audio piece does not fit what the workspace accepts.");
      batch.set(doc(deps.db, ...lessonPath(meta.workspaceId, meta.packId), meta.lessonId, "chunks", String(piece.index)), chunk);
    }
    await bounded(batch.commit(), deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  } catch (error) {
    throw wrap(error);
  }
}

/** The lessons of a pack on the server, without their audio. A document that does not check out is left out. */
export async function listRemoteLessons(deps: AudioRemoteDeps, workspaceId: string, packId: string): Promise<LessonMeta[]> {
  if (!online()) throw new AudioRemoteError("offline", "Listing lessons needs a connection.");
  const snapshot = await bounded(getDocsFromServer(collection(deps.db, ...lessonPath(workspaceId, packId))), deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const lessons: LessonMeta[] = [];
  for (const snap of snapshot.docs) {
    const parsed = AudioLessonDocSchema.safeParse(snap.data({ serverTimestamps: "estimate" }));
    if (!parsed.success) continue;
    const d = parsed.data;
    const created = d.createdAt as { toMillis?: () => number };
    lessons.push({
      workspaceId,
      packId,
      lessonId: snap.id,
      conceptId: d.conceptId,
      packVersion: d.packVersion,
      mode: d.mode,
      title: d.title,
      lines: d.lines,
      durationMs: d.durationMs,
      bytes: d.bytes,
      checksum: d.checksum,
      createdAt: typeof created.toMillis === "function" ? created.toMillis() : 0,
      ...(d.model ? { model: d.model } : {}),
    });
  }
  return lessons.sort((a, b) => b.createdAt - a.createdAt);
}

/** Read the audio of a lesson (two or three document reads) and check it against the lesson's checksum. */
export async function downloadLesson(deps: AudioRemoteDeps, meta: LessonMeta, onProgress?: (fraction: number) => void): Promise<Uint8Array> {
  if (!online()) throw new AudioRemoteError("offline", "Downloading needs a connection.");
  const snapshot = await bounded(getDocsFromServer(collection(deps.db, ...lessonPath(meta.workspaceId, meta.packId), meta.lessonId, "chunks")), deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const pieces: { index: number; payload: Uint8Array; checksum: string }[] = [];
  for (const snap of snapshot.docs) {
    const parsed = AudioChunkDocSchema.safeParse(snap.data());
    if (!parsed.success) throw new AudioRemoteError("corrupt", "An audio piece did not check out.");
    const payload = parsed.data.payload;
    pieces.push({ index: parsed.data.index, payload: payload instanceof Uint8Array ? payload : payload.toUint8Array(), checksum: parsed.data.checksum });
  }
  if (pieces.length === 0) throw new AudioRemoteError("missing", "That lesson's audio is not on the server.");
  onProgress?.(0.9);
  try {
    const file = await joinAudio(pieces, { chunkCount: Math.max(...pieces.map((p) => p.index)) + 1, bytes: meta.bytes, checksum: meta.checksum });
    onProgress?.(1);
    return file;
  } catch (error) {
    throw wrap(error);
  }
}

/** Remove a lesson and its audio from the server (staff). */
export async function deleteRemoteLesson(deps: AudioRemoteDeps, workspaceId: string, packId: string, lessonId: string): Promise<void> {
  if (!online()) throw new AudioRemoteError("offline", "Removing a lesson needs a connection.");
  try {
    const chunks = await bounded(getDocsFromServer(collection(deps.db, ...lessonPath(workspaceId, packId), lessonId, "chunks")), deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const batch = writeBatch(deps.db);
    for (const chunk of chunks.docs) batch.delete(chunk.ref);
    batch.delete(doc(deps.db, ...lessonPath(workspaceId, packId), lessonId));
    await bounded(batch.commit(), deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  } catch (error) {
    throw wrap(error);
  }
}
