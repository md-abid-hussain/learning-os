import {
  Bytes,
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  deleteField,
} from "firebase/firestore";
import {
  PackDocSchema,
  PackSchema,
  PackVersionDocSchema,
  ChunkDocSchema,
  CHUNK_TYPES,
  buildChunkFields,
  chunkPack,
  chunkTypeForKind,
  decodeChunkPayload,
  sha256HexOf,
  type ChunkType,
  type Pack,
} from "@learning-os/schema";
export interface PackRepository {
  /** The newest version of every pack in a workspace. Optional: without it, packs are looked up one by one. */
  list?(workspaceId: string): Promise<{ packId: string; version: number; origin: "sample" | "cloud" | "local" }[]>;
  get(workspaceId: string, packId: string, version?: number): Promise<{ pack: Pack; version: number; origin: "sample" | "cloud" | "local" } | null>;
  save(workspaceId: string, pack: unknown, options?: { version?: number; origin?: "sample" | "cloud" | "local" }): Promise<unknown>;
  delete(workspaceId: string, packId: string, version?: number): Promise<void>;
}

/*
 * The pack store: publish a pack from the local repository to a workspace on the server, and download packs back into
 * the local repository (system design 3.1 and 3.3). Relative imports only, so the emulator tests in tests/rules can
 * load this file directly. Nothing here shows text to a person: failures are `PackStoreError`s with a stable code.
 */

export type PackStoreErrorCode =
  | "offline" // no connection, or the server did not answer in time
  | "denied" // the rules refused (for example a guest publishing, or the rules are not deployed yet)
  | "invalid" // the pack does not fit the document limits (titles, ids, size)
  | "corrupt" // downloaded data failed its checksum or its schema
  | "stale" // the server changed under us (a version we meant to create is already published)
  | "missing"; // the pack or version is not on the server

export class PackStoreError extends Error {
  constructor(
    readonly code: PackStoreErrorCode,
    message: string,
    options?: { cause?: unknown; /** The server did not answer in time: the write may still land later. */ timedOut?: boolean },
  ) {
    super(message, options);
    this.name = "PackStoreError";
    this.timedOut = options?.timedOut === true;
  }
  readonly timedOut: boolean;
}

export interface PackStoreDeps {
  db: Firestore;
  /** The signed-in person. */
  uid: string;
  repo: PackRepository;
  /** Give up waiting for the server after this long. Default 30 s. */
  timeoutMs?: number;
  /** The most chunks and bytes a publish re-reads inside its transaction; above it the chunks are checked just before. For tests. */
  txLimits?: { chunks: number; bytes: number };
  /** First wait between looks at the server after a commit timed out (then twice, then four times as long). Default 1 s. */
  adoptWaitMs?: number;
  /** Called after a pack was saved into the local repository (publish and download both do). */
  onStored?(info: { workspaceId: string; packId: string; version: number }): void;
}

const DEFAULT_TIMEOUT_MS = 30_000;
/** A draft version of another person younger than this is taken to be a publish in progress, not one that was left behind. */
const OTHER_DRAFT_LIVE_MS = 10 * 60_000;
/** One commit carries at most this much chunk data: a request is limited to 10 MiB. */
const BATCH_BYTES = 1024 * 1024;
/**
 * A commit that uploads chunk data gets more time the more it carries, because the upload, not the server, is what is slow:
 * measured on a home connection a 3.6 MB pack uploads at about 90 KB/s, so one 4 MiB commit overran the 30 s limit and the
 * publish failed and started again from nothing. Commits are now at most about 1 MiB, each allowed 20 s per MiB on top of the base.
 */
const UPLOAD_MS_PER_BYTE = 20_000 / (1024 * 1024);
export const commitTimeoutMs = (baseMs: number, bytes: number): number => baseMs + Math.ceil(bytes * UPLOAD_MS_PER_BYTE);
const BATCH_OPS = 100;
/**
 * A transaction reads each chunk of the draft again before publishing. Those reads are downloads held under a lock until the
 * commit (a transaction lives at most 270 s, and ours must also finish inside the store's timeout), so only a pack up to this
 * size is checked that way. A builder pack is
 * a handful of chunks (at most 60 concepts of about 30 KB each, plus diagrams, in chunks of up to 900 KB); a larger one (an
 * imported or hand-made pack of thousands of questions) is checked by a read just before the transaction instead.
 */
export const TX_CHUNK_LIMITS = { chunks: 40, bytes: 4 * 1024 * 1024 };

const codeOf = (error: unknown): string | undefined =>
  typeof error === "object" && error !== null ? (error as { code?: string }).code : undefined;

function wrap(error: unknown): PackStoreError {
  if (error instanceof PackStoreError) return error;
  const code = codeOf(error);
  if (code === "permission-denied") return new PackStoreError("denied", "The server refused this.", { cause: error });
  return new PackStoreError("offline", "The server could not be reached.", { cause: error });
}

function bounded<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new PackStoreError("offline", "The server did not answer in time.", { timedOut: true })), ms);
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

const online = () => typeof navigator === "undefined" || navigator.onLine !== false;

/** Checksum of a version: SHA-256 over `id:checksum` of every chunk, in the order of `chunkIds`. */
export async function versionChecksum(chunks: readonly { id: string; checksum: string }[]): Promise<string> {
  return sha256HexOf(new TextEncoder().encode(chunks.map((c) => `${c.id}:${c.checksum}`).join("\n")));
}

const chunkIdFor = (type: ChunkType, index: number) => `${type}-${index}`;

// ---------------------------------------------------------------- publish

export interface PublishResult {
  packId: string;
  version: number;
  chunks: number;
  /** False when the version was published but could not be saved on this device (run Get packs to fetch it). */
  localSaved: boolean;
}

/**
 * Write the pack in the local repository to `workspaceId` as the next version, in the order the rules require:
 * 1. the pack document (a draft with no version, only if it does not exist yet), a draft version and its chunks, in
 *    commits that stay within the request size;
 * 2. one commit that marks the version published and moves the pack to it.
 * A publish that stopped half way leaves a draft version behind; the next publish removes it first. The pack becomes
 * visible to the workspace's members only in step 2. On success the published copy is saved locally as that version.
 */
export async function publishPack(deps: PackStoreDeps, workspaceId: string, packId: string, options: { localVersion?: number; /** Publish to these batches only (the pack becomes `assigned`). Left out: every member, unless the pack is already assigned. */ batchIds?: string[] } = {}): Promise<PublishResult> {
  const { db, uid, repo } = deps;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!online()) throw new PackStoreError("offline", "Publishing needs a connection.");

  const stored = await repo.get(workspaceId, packId, options.localVersion);
  if (!stored) throw new PackStoreError("missing", "That pack is not saved on this device.");
  const pack = stored.pack;

  const packRef = doc(db, "workspaces", workspaceId, "packs", packId);
  // A republish without a subject must not leave an earlier one on the document.
  const clearSubject = pack.subject ? {} : { subject: deleteField() };
  const meta = { title: pack.title, subjectProfile: pack.subjectProfile, ...(pack.subject ? { subject: pack.subject } : {}), level: pack.level, language: pack.language };
  // Check the pack fields against the document limits before anything is sent.
  const draftPack = PackDocSchema.safeParse({
    ...meta,
    currentVersion: 0,
    visibility: "draft",
    assignedBatchIds: [],
    createdBy: uid,
    createdAt: { _methodName: "serverTimestamp" },
    updatedAt: { _methodName: "serverTimestamp" },
  });
  if (!draftPack.success) throw new PackStoreError("invalid", `Pack fields do not fit: ${draftPack.error.issues[0]?.path.join(".")}`);

  // Chunks and their checksums.
  const parts = chunkPack(pack);
  const built = await Promise.all(
    parts.map(async (part) => {
      const type = chunkTypeForKind(part.kind);
      const fields = await buildChunkFields(type, part.index, part.items);
      return { id: chunkIdFor(type, part.index), ...fields };
    }),
  );
  const chunkIds = built.map((c) => c.id);
  const checksum = await versionChecksum(built);
  const conceptIndex = pack.concepts.map((c) => ({ id: c.id, title: c.title, prerequisites: c.prerequisites }));

  try {
    // The server's view of the pack decides the version number, never the local one.
    const existing = await bounded(getDocFromServer(packRef), timeoutMs);
    const existingVisibility = existing.exists() ? (existing.get("visibility") as string | undefined) : undefined;
    if (existingVisibility === "archived") throw new PackStoreError("stale", "That pack was archived.");
    const currentVersion = existing.exists() ? ((existing.get("currentVersion") as number | undefined) ?? 0) : 0;
    const version = currentVersion + 1;
    const versionRef = doc(packRef, "versions", String(version));
    await discardDraft(deps, packRef, version, existing.exists(), timeoutMs);

    const draftVersion = {
      version,
      status: "draft",
      schemaVersion: 1,
      conceptCount: pack.concepts.length,
      questionCount: pack.questions.length,
      chunkIds,
      conceptIndex,
      title: pack.title,
      level: pack.level,
      language: pack.language,
      createdBy: uid,
      createdAt: serverTimestamp(),
    };
    const checked = PackVersionDocSchema.safeParse(draftVersion);
    if (!checked.success) throw new PackStoreError("invalid", `The version does not fit: ${checked.error.issues[0]?.path.join(".")}`);

    // Step 1: pack (if new) + draft version + chunks, split by size.
    let batch = writeBatch(db);
    let ops = 0;
    let bytes = 0;
    // When our draft was created, as the server stamped it: a draft that is removed and made again by another run
    // (the same account on a second device) has a different stamp, which is how we notice before publishing.
    let draftStamp: number | undefined;
    const flush = async () => {
      if (ops > 0) await bounded(batch.commit(), commitTimeoutMs(timeoutMs, bytes));
      if (draftStamp === undefined) draftStamp = stampOf(await bounded(getDocFromServer(versionRef), timeoutMs), uid);
      batch = writeBatch(db);
      ops = 0;
      bytes = 0;
    };
    if (!existing.exists()) {
      batch.set(packRef, { ...meta, currentVersion: 0, visibility: "draft", assignedBatchIds: [], createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      ops += 1;
    }
    batch.set(versionRef, draftVersion);
    ops += 1;
    for (const chunk of built) {
      if (ops >= BATCH_OPS || (bytes > 0 && bytes + chunk.bytes > BATCH_BYTES)) await flush();
      const { id: _id, ...fields } = chunk;
      const parsed = ChunkDocSchema.safeParse({ ...fields, createdAt: { _methodName: "serverTimestamp" } });
      if (!parsed.success) throw new PackStoreError("invalid", `Chunk ${chunk.id} does not fit: ${parsed.error.issues[0]?.message}`);
      batch.set(doc(versionRef, "chunks", chunk.id), {
        type: chunk.type,
        index: chunk.index,
        payload: Bytes.fromUint8Array(chunk.payload),
        bytes: chunk.bytes,
        checksum: chunk.checksum,
        createdAt: serverTimestamp(),
      });
      ops += 1;
      bytes += chunk.bytes;
    }
    await flush();

    // Between the draft writes and the publish, another publisher may have removed or replaced our draft: look again.
    const limits = deps.txLimits ?? TX_CHUNK_LIMITS;
    const checkChunksInTransaction = built.length <= limits.chunks && built.reduce((n, c) => n + c.bytes, 0) <= limits.bytes;
    await verifyDraft(versionRef, uid, draftStamp, checkChunksInTransaction ? undefined : built, timeoutMs);

    // Step 2: publish the version and move the pack to it, in one transaction that re-reads the draft and the pack.
    const publishVersion = { status: "published", checksum, publishedAt: serverTimestamp() };
    // A pack already assigned to batches stays assigned: publishing a version never widens who can see it. Publishing
    // to chosen batches makes the pack assigned to exactly those batches (an assigned pack may add batches, never lose them here).
    const audience = options.batchIds?.length ? options.batchIds.slice(0, 50) : undefined;
    let packUpdate: Record<string, unknown>;
    if (audience) {
      const before = (existing.exists() ? (existing.get("assignedBatchIds") as string[] | undefined) : undefined) ?? [];
      const union = existingVisibility === "assigned" ? [...new Set([...before, ...audience])].slice(0, 50) : audience;
      if (existingVisibility === "published") throw new PackStoreError("stale", "That pack is already published to everyone.");
      packUpdate = { ...meta, ...clearSubject, currentVersion: version, visibility: "assigned", assignedBatchIds: union, updatedAt: serverTimestamp() };
    } else {
      packUpdate = { ...meta, ...clearSubject, currentVersion: version, visibility: existingVisibility === "assigned" ? "assigned" : "published", updatedAt: serverTimestamp() };
    }
    try {
      await bounded(
        runTransaction(db, async (tx) => {
          const draft = await tx.get(versionRef);
          if (!draft.exists() || draft.get("status") !== "draft" || draft.get("createdBy") !== uid || stampOf(draft, uid) !== draftStamp) {
            throw new PackStoreError("stale", "Someone else changed this version while it was being published. Try again.");
          }
          // Every chunk we wrote is still there with our checksum. Another run clearing a draft deletes chunks before the
          // version document, so only this read, inside the transaction, shows it in time.
          const seen = await Promise.all((checkChunksInTransaction ? built : []).map((chunk) => tx.get(doc(versionRef, "chunks", chunk.id))));
          if (seen.some((snap, i) => !snap.exists() || snap.get("checksum") !== built[i]!.checksum)) {
            throw new PackStoreError("stale", "Someone else changed this version while it was being published. Try again.");
          }
          const current = await tx.get(packRef);
          const now = current.exists() ? ((current.get("currentVersion") as number | undefined) ?? 0) : 0;
          if (now !== version - 1) throw new PackStoreError("stale", "Another version was published first. Refresh and try again.");
          tx.update(versionRef, publishVersion);
          tx.update(packRef, packUpdate);
        }),
        timeoutMs,
      );
    } catch (error) {
      // A commit that timed out may still land. If the server shows our version published with our checksum, it is ours.
      // The transaction may still be running behind the timeout, so look a few times before reporting a failure
      // (a retry after a late commit would otherwise publish the same pack a second time).
      if (!(error instanceof PackStoreError && error.timedOut && (await adoptWhenLanded(versionRef, uid, checksum, timeoutMs, deps.adoptWaitMs ?? 1000)))) throw error;
    }

    // From here the version is on the server. A failure to save it locally must not read as "not published".
    let localSaved = true;
    try {
      await repo.save(workspaceId, pack, { version, origin: "cloud" });
      // The row the publish started from was an unpublished build: the cloud copy replaces it.
      if (options.localVersion !== undefined && options.localVersion !== version) await repo.delete(workspaceId, packId, options.localVersion);
      deps.onStored?.({ workspaceId, packId, version });
    } catch {
      localSaved = false;
    }
    return { packId, version, chunks: built.length, localSaved };
  } catch (error) {
    throw wrap(error);
  }
}

/** A draft left by a publish that stopped half way: remove it (chunks first, in the same commits) so its number can be used. */
async function discardDraft(deps: PackStoreDeps, packRef: ReturnType<typeof doc>, version: number, packExists: boolean, timeoutMs: number): Promise<void> {
  const versionRef = doc(packRef, "versions", String(version));
  const existing = await bounded(getDocFromServer(versionRef), timeoutMs);
  if (!existing.exists()) return;
  if (existing.get("status") !== "draft") throw new PackStoreError("stale", "That version was already published. Refresh and try again.");
  // A draft of someone else who is publishing right now is theirs: deleting its chunks would corrupt their publish.
  // One that has sat for a while was left behind and can go.
  // A publish creates the pack and its first draft in one commit, so a draft under a pack that does not exist is never live.
  if (packExists && existing.get("createdBy") !== deps.uid) {
    const created = existing.get("createdAt") as { toMillis?: () => number } | null | undefined;
    const busy = new PackStoreError("stale", "Someone else is publishing this pack right now. Try again in a few minutes.");
    if (typeof created?.toMillis !== "function") throw busy;
    // Both times are the server's: this device's clock may be hours off. If the server time cannot be had, keep the draft.
    const now = await serverNow(packRef, timeoutMs).catch(() => undefined);
    if (now === undefined || now - created.toMillis() < OTHER_DRAFT_LIVE_MS) throw busy;
  }
  const chunks = await bounded(getDocsFromServer(collection(versionRef, "chunks")), timeoutMs);
  const refs = chunks.docs.map((d) => d.ref);
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(deps.db);
    for (const ref of refs.slice(i, i + 400)) batch.delete(ref);
    await bounded(batch.commit(), timeoutMs);
  }
  await bounded(deleteDoc(versionRef), timeoutMs);
}

/**
 * What time it is on the server, in ms: the pack's `updatedAt` is set to the server's clock and read back. Only used when
 * another person's draft is in the way, so an ordinary publish pays nothing for it.
 */
async function serverNow(packRef: ReturnType<typeof doc>, timeoutMs: number): Promise<number | undefined> {
  await bounded(updateDoc(packRef, { updatedAt: serverTimestamp() }), timeoutMs);
  const seen = await bounded(getDocFromServer(packRef), timeoutMs);
  const at = seen.get("updatedAt") as { toMillis?: () => number } | null | undefined;
  return typeof at?.toMillis === "function" ? at.toMillis() : undefined;
}

/** The server's creation stamp of our draft, in ms; -1 when the draft is not ours. */
function stampOf(draft: { exists(): boolean; get(field: string): unknown }, uid: string): number {
  if (!draft.exists() || draft.get("createdBy") !== uid) return -1;
  const created = draft.get("createdAt") as { toMillis?: () => number } | null | undefined;
  return typeof created?.toMillis === "function" ? created.toMillis() : -1;
}

/**
 * Our draft is still there and is the one we made (same creation stamp). For a pack too large for the transaction to re-read
 * its chunks (`chunks` given), this read also checks every chunk; the transaction then checks only the stamp, so a run that
 * clears the draft in the last moments can still get through (a pack that large is rare and the checksum on download refuses it).
 */
async function verifyDraft(
  versionRef: ReturnType<typeof doc>,
  uid: string,
  stamp: number | undefined,
  chunks: readonly { id: string; checksum: string }[] | undefined,
  timeoutMs: number,
): Promise<void> {
  const stale = () => new PackStoreError("stale", "Someone else changed this version while it was being published. Try again.");
  const draft = await bounded(getDocFromServer(versionRef), timeoutMs);
  if (!draft.exists() || draft.get("status") !== "draft" || stamp === undefined || stamp < 0 || stampOf(draft, uid) !== stamp) throw stale();
  if (!chunks) return;
  const have = new Map((await bounded(getDocsFromServer(collection(versionRef, "chunks")), timeoutMs)).docs.map((d) => [d.id, d.get("checksum") as string | undefined]));
  if (!chunks.every((c) => have.get(c.id) === c.checksum)) throw stale();
}

/** After a timeout: look up to three times, waiting longer each time, for our version to show up as published. */
async function adoptWhenLanded(versionRef: ReturnType<typeof doc>, uid: string, checksum: string, timeoutMs: number, waitMs: number): Promise<boolean> {
  for (const wait of [0, waitMs, waitMs * 2]) {
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    if (await publishedAsOurs(versionRef, uid, checksum, timeoutMs)) return true;
  }
  return false;
}

/** After a commit timed out: is this version published, by us, with the checksum we sent? */
async function publishedAsOurs(versionRef: ReturnType<typeof doc>, uid: string, checksum: string, timeoutMs: number): Promise<boolean> {
  try {
    const seen = await bounded(getDocFromServer(versionRef), timeoutMs);
    return seen.exists() && seen.get("status") === "published" && seen.get("checksum") === checksum && seen.get("createdBy") === uid;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- download

/** A pack that is published in the workspace, and how it compares with this device. */
export interface RemotePack {
  packId: string;
  title: string;
  level: string;
  remoteVersion: number;
  /** The version saved on this device that came from the workspace, if any. */
  localVersion: number | null;
  /**
   * new: not on this device. update: a newer version is published. current: up to date. conflict: this device has a
   * pack with the same id that did not come from the workspace, so it is left alone.
   */
  status: "new" | "update" | "current" | "conflict";
}

/** The packs published in a workspace, compared with the local repository. One read per pack. */
export async function listRemotePacks(deps: PackStoreDeps, workspaceId: string): Promise<RemotePack[]> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!online()) throw new PackStoreError("offline", "Getting packs needs a connection.");
  try {
    const snap = await bounded(getDocsFromServer(query(collection(deps.db, "workspaces", workspaceId, "packs"), where("visibility", "==", "published"))), timeoutMs);
    // Packs assigned to the member's batches: a list query cannot prove batch overlap, so read the assignments the rules
    // let this member see, then each pack by id (the rules allow exactly those reads).
    const docs: { id: string; get(field: string): unknown }[] = [...snap.docs];
    try {
    const me = await bounded(getDocFromServer(doc(deps.db, "workspaces", workspaceId, "members", deps.uid)), timeoutMs);
    const batchIds = ((me.exists() ? me.get("batchIds") : []) as string[] | undefined) ?? [];
    if (batchIds.length > 0) {
      const assigned = await bounded(getDocsFromServer(query(collection(deps.db, "workspaces", workspaceId, "assignments"), where("batchIds", "array-contains-any", batchIds.slice(0, 30)))), timeoutMs);
      const have = new Set(docs.map((d) => d.id));
      for (const packId of new Set(assigned.docs.map((a) => String(a.get("packId"))))) {
        if (have.has(packId)) continue;
        const pack = await bounded(getDocFromServer(doc(deps.db, "workspaces", workspaceId, "packs", packId)), timeoutMs).catch(() => null);
        if (pack?.exists() && (pack.get("visibility") === "assigned" || pack.get("visibility") === "published")) docs.push(pack);
      }
    }
    } catch {
      // The packs published to everyone are still listed when the assigned ones could not be read.
    }
    const result: RemotePack[] = [];
    // One read of the device's packs, when the repository can list them, instead of one read per pack.
    const listed = deps.repo.list ? new Map((await deps.repo.list(workspaceId)).map((p) => [p.packId, p])) : undefined;
    for (const d of docs) {
      const remoteVersion = d.get("currentVersion") as number;
      const local = listed ? (listed.get(d.id) ?? null) : await deps.repo.get(workspaceId, d.id);
      let status: RemotePack["status"];
      if (!local) status = "new";
      else if (local.origin !== "cloud") status = "conflict";
      else status = local.version >= remoteVersion ? "current" : "update";
      result.push({
        packId: d.id,
        title: String(d.get("title") ?? d.id),
        level: String(d.get("level") ?? ""),
        remoteVersion,
        localVersion: local?.origin === "cloud" ? local.version : null,
        status,
      });
    }
    return result.sort((a, b) => a.title.localeCompare(b.title) || a.packId.localeCompare(b.packId));
  } catch (error) {
    throw wrap(error);
  }
}

/**
 * Download one published version, check every chunk and the whole version against their checksums, validate the pack,
 * and save it into the local repository so it can be studied offline. Nothing is saved unless everything checks out.
 */
export async function downloadPack(deps: PackStoreDeps, workspaceId: string, packId: string, version?: number): Promise<{ packId: string; version: number }> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!online()) throw new PackStoreError("offline", "Getting packs needs a connection.");
  try {
    const packRef = doc(deps.db, "workspaces", workspaceId, "packs", packId);
    const packSnap = await bounded(getDocFromServer(packRef), timeoutMs);
    if (!packSnap.exists()) throw new PackStoreError("missing", "That pack is not in this workspace.");
    const wanted = version ?? ((packSnap.get("currentVersion") as number | undefined) ?? 0);
    if (wanted < 1) throw new PackStoreError("missing", "That pack has no published version.");
    // Never replace a build of this person's own that was not published: it has the same pack id by chance or by edit.
    const own = await deps.repo.get(workspaceId, packId);
    if (own !== null && own.origin !== "cloud") throw new PackStoreError("stale", "This device has its own copy of that pack.");

    const versionRef = doc(packRef, "versions", String(wanted));
    const versionSnap = await bounded(getDocFromServer(versionRef), timeoutMs);
    if (!versionSnap.exists()) throw new PackStoreError("missing", "That version is not on the server.");
    const manifest = PackVersionDocSchema.safeParse(versionSnap.data());
    if (!manifest.success || manifest.data.status === "draft" || manifest.data.checksum === undefined) {
      throw new PackStoreError("corrupt", "The version manifest is not valid.");
    }

    const chunkSnap = await bounded(getDocsFromServer(collection(versionRef, "chunks")), timeoutMs);
    const byId = new Map(chunkSnap.docs.map((d) => [d.id, d]));
    const ordered: { id: string; type: ChunkType; index: number; items: unknown[]; checksum: string }[] = [];
    for (const id of manifest.data.chunkIds) {
      const chunk = byId.get(id);
      if (!chunk) throw new PackStoreError("corrupt", `Chunk ${id} is missing.`);
      const parsed = ChunkDocSchema.safeParse(chunk.data());
      if (!parsed.success) throw new PackStoreError("corrupt", `Chunk ${id} is not valid.`);
      const payload = parsed.data.payload instanceof Uint8Array ? parsed.data.payload : parsed.data.payload.toUint8Array();
      if ((await sha256HexOf(payload)) !== parsed.data.checksum) throw new PackStoreError("corrupt", `Chunk ${id} failed its checksum.`);
      if (!(CHUNK_TYPES as readonly string[]).includes(parsed.data.type)) throw new PackStoreError("corrupt", `Chunk ${id} has an unknown type.`);
      let items: unknown[];
      try {
        items = decodeChunkPayload(payload);
      } catch {
        throw new PackStoreError("corrupt", `Chunk ${id} could not be read.`);
      }
      ordered.push({ id, type: parsed.data.type, index: parsed.data.index, items, checksum: parsed.data.checksum });
    }
    if ((await versionChecksum(ordered)) !== manifest.data.checksum) throw new PackStoreError("corrupt", "The version failed its checksum.");

    const sections: Record<"concepts" | "questions" | "examples" | "diagrams", unknown[]> = { concepts: [], questions: [], examples: [], diagrams: [] };
    for (const chunk of [...ordered].sort((a, b) => a.index - b.index)) {
      if (chunk.type === "audio") continue; // audio chunks arrive with the audio feature
      sections[chunk.type].push(...chunk.items);
    }
    const checked = PackSchema.safeParse({
      schemaVersion: 1,
      id: packId,
      // The title, level and language of the version itself; versions published before they were stored use the pack's.
      title: manifest.data.title ?? packSnap.get("title"),
      subjectProfile: packSnap.get("subjectProfile"),
      subject: packSnap.get("subject") ?? undefined,
      level: manifest.data.level ?? packSnap.get("level"),
      language: manifest.data.language ?? packSnap.get("language"),
      concepts: sections.concepts,
      questions: sections.questions,
      workedExamples: sections.examples,
      diagrams: sections.diagrams,
    });
    if (!checked.success) throw new PackStoreError("corrupt", "The pack is not valid.");

    await deps.repo.save(workspaceId, checked.data, { version: wanted, origin: "cloud" });
    deps.onStored?.({ workspaceId, packId, version: wanted });
    return { packId, version: wanted };
  } catch (error) {
    throw wrap(error);
  }
}

export interface RefreshResult {
  /** Packs saved to this device in this round. */
  downloaded: { packId: string; version: number }[];
  /** Packs that could not be downloaded, with the reason. They are tried again on the next refresh. */
  failed: { packId: string; code: PackStoreErrorCode }[];
  /** Packs left alone because this device has its own pack with the same id. */
  conflicts: string[];
  /** Packs published in the workspace, after the refresh. */
  available: number;
}

/** "Get packs": download every new or updated published pack. One failure does not stop the others. */
export async function refreshPacks(deps: PackStoreDeps, workspaceId: string): Promise<RefreshResult> {
  const remote = await listRemotePacks(deps, workspaceId);
  const result: RefreshResult = { downloaded: [], failed: [], conflicts: [], available: remote.length };
  for (const pack of remote) {
    if (pack.status === "conflict") result.conflicts.push(pack.packId);
    if (pack.status !== "new" && pack.status !== "update") continue;
    try {
      result.downloaded.push(await downloadPack(deps, workspaceId, pack.packId, pack.remoteVersion));
    } catch (error) {
      result.failed.push({ packId: pack.packId, code: error instanceof PackStoreError ? error.code : "offline" });
    }
  }
  return result;
}

export type { Pack };

/** The checksum a pack would have as a published version, so a local copy can be compared with the published one without downloading it. */
export async function packChecksum(pack: Pack): Promise<string> {
  const built = await Promise.all(
    chunkPack(pack).map(async (part) => {
      const type = chunkTypeForKind(part.kind);
      const fields = await buildChunkFields(type, part.index, part.items);
      return { id: chunkIdFor(type, part.index), checksum: fields.checksum };
    }),
  );
  return versionChecksum(built);
}
