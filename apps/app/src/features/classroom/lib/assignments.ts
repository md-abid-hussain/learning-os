import { Timestamp, collection, deleteDoc, doc, getDocFromServer, getDocs, query, serverTimestamp, where, writeBatch, type Firestore } from "firebase/firestore";
import { newToken } from "@learning-os/schema";
import { GroupError, type Person } from "./groups";

/*
 * Assigning a published version of a pack to batches (screen spec S4.3). The assignment and, for a pack that is
 * assigned rather than published to everyone, the pack's batch list are written in one batch, so the rules can check
 * them together (an assignment may only name batches the pack's audience covers). Relative imports only.
 */

const TIMEOUT_MS = 15_000;
const codeOf = (error: unknown): string | undefined => (typeof error === "object" && error !== null ? (error as { code?: string }).code : undefined);

async function run<T>(work: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new GroupError("offline")), TIMEOUT_MS);
  });
  try {
    return await Promise.race([work(), deadline]);
  } catch (error) {
    if (error instanceof GroupError) throw error;
    throw new GroupError(codeOf(error) === "permission-denied" ? "denied" : "offline", { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

export interface AssignmentRow {
  id: string;
  packId: string;
  version: number;
  batchIds: string[];
  dueAt: number | null;
  createdAt: number | null;
}

/**
 * One row per unit. Assigning a unit again leaves a second assignment document, and the list showed the unit twice. The newest
 * stays (the list is newest first); `ids` holds every document of the unit, so removing the row removes them all.
 */
export function oneRowPerUnit<T extends { id: string; packId: string }>(rows: readonly T[]): (T & { ids: string[] })[] {
  const byPack = new Map<string, T & { ids: string[] }>();
  for (const row of rows) {
    const seen = byPack.get(row.packId);
    if (seen) seen.ids.push(row.id);
    else byPack.set(row.packId, { ...row, ids: [row.id] });
  }
  return [...byPack.values()];
}

/** Every assignment of the workspace (staff). */
export function listAssignments(db: Firestore, workspaceId: string): Promise<AssignmentRow[]> {
  return run(async () => {
    const snap = await getDocs(collection(db, "workspaces", workspaceId, "assignments"));
    return snap.docs
      .map((d): AssignmentRow => ({
        id: d.id,
        packId: String(d.get("packId")),
        version: Number(d.get("version")),
        batchIds: (d.get("batchIds") as string[] | undefined) ?? [],
        dueAt: (d.get("dueAt") as Timestamp | undefined)?.toMillis() ?? null,
        createdAt: (d.get("createdAt") as Timestamp | undefined)?.toMillis() ?? null,
      }))
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  });
}

export interface Assign {
  packId: string;
  /** The published version being assigned. */
  version: number;
  batchIds: string[];
  dueAt?: number;
}

/**
 * Assign a published version to batches. If the pack is assigned to batches, the new batches join its list in the same
 * commit; a pack published to everyone already reaches them, so only the assignment (and its due date) is written.
 */
export function assignPack(db: Firestore, person: Person, workspaceId: string, assign: Assign): Promise<string> {
  if (assign.batchIds.length === 0) return Promise.reject(new GroupError("invalid"));
  return run(async () => {
    const packRef = doc(db, "workspaces", workspaceId, "packs", assign.packId);
    const pack = await getDocFromServer(packRef);
    if (!pack.exists() || Number(pack.get("currentVersion")) < assign.version || pack.get("visibility") === "archived") throw new GroupError("invalid");
    const id = newToken();
    const batch = writeBatch(db);
    batch.set(doc(db, "workspaces", workspaceId, "assignments", id), {
      packId: assign.packId,
      version: assign.version,
      batchIds: assign.batchIds.slice(0, 50),
      ...(assign.dueAt ? { dueAt: Timestamp.fromMillis(assign.dueAt) } : {}),
      createdBy: person.uid,
      createdAt: serverTimestamp(),
    });
    if (pack.get("visibility") === "assigned") {
      const before = (pack.get("assignedBatchIds") as string[] | undefined) ?? [];
      const union = [...new Set([...before, ...assign.batchIds])].slice(0, 50);
      if (union.length !== before.length) batch.update(packRef, { assignedBatchIds: union, updatedAt: serverTimestamp() });
    }
    await batch.commit();
    return id;
  });
}

export const deleteAssignment = (db: Firestore, workspaceId: string, id: string) => run(() => deleteDoc(doc(db, "workspaces", workspaceId, "assignments", id)));

/** The assignments a learner can read: the rules let them read those that name one of their batches, so the list asks exactly that. */
export function listMyAssignments(db: Firestore, workspaceId: string, myBatchIds: string[]): Promise<AssignmentRow[]> {
  if (myBatchIds.length === 0) return Promise.resolve([]);
  return run(async () => {
    const snap = await getDocs(query(collection(db, "workspaces", workspaceId, "assignments"), where("batchIds", "array-contains-any", myBatchIds.slice(0, 30))));
    return snap.docs
      .map((d): AssignmentRow => ({
        id: d.id,
        packId: String(d.get("packId")),
        version: Number(d.get("version")),
        batchIds: (d.get("batchIds") as string[] | undefined) ?? [],
        dueAt: (d.get("dueAt") as Timestamp | undefined)?.toMillis() ?? null,
        createdAt: (d.get("createdAt") as Timestamp | undefined)?.toMillis() ?? null,
      }))
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  });
}
