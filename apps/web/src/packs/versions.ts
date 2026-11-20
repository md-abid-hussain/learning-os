import { collection, doc, getDocFromServer, getDocsFromServer, type Firestore } from "firebase/firestore";

/** One version of a pack on the server, as the version list shows it. Staff read every status; learners only published ones. */
export interface RemoteVersion {
  version: number;
  status: "draft" | "published" | "retired";
  conceptCount: number;
  questionCount: number;
  publishedAt: Date | null;
}

export interface PackHistory {
  currentVersion: number;
  visibility: string;
  versions: RemoteVersion[];
}

/** The pack's versions, newest first, and which one is current. Null when the pack has never been published. Throws on a failed read. */
export async function loadPackHistory(db: Firestore, workspaceId: string, packId: string): Promise<PackHistory | null> {
  const packRef = doc(db, "workspaces", workspaceId, "packs", packId);
  const pack = await getDocFromServer(packRef);
  if (!pack.exists()) return null;
  const snap = await getDocsFromServer(collection(packRef, "versions"));
  const versions = snap.docs
    .map((d): RemoteVersion => {
      const at = d.get("publishedAt") as { toDate?: () => Date } | undefined;
      return {
        version: Number(d.get("version") ?? d.id),
        status: d.get("status") as RemoteVersion["status"],
        conceptCount: Number(d.get("conceptCount") ?? 0),
        questionCount: Number(d.get("questionCount") ?? 0),
        publishedAt: at?.toDate ? at.toDate() : null,
      };
    })
    .filter((v) => v.status !== "draft")
    .sort((a, b) => b.version - a.version);
  return { currentVersion: Number(pack.get("currentVersion") ?? 0), visibility: String(pack.get("visibility") ?? "draft"), versions };
}
