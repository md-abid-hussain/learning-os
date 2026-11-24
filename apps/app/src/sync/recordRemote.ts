import { Timestamp, collection, doc, getDocsFromServer, limit, orderBy, query, serverTimestamp, setDoc, startAfter, where, type DocumentSnapshot, type Firestore, type Query, type QuerySnapshot } from "firebase/firestore";
import { RECORD_KINDS, RecordDocSchema, type RecordKind } from "@learning-os/schema";
import type { RecordRemote, RemoteRecord } from "./recordSync";

const PAGE = 100;
const MAX_PAGES = 200;
/** The SDK waits a long time on a dead connection; a round should not. */
const WRITE_DEADLINE_MS = 20_000;

/** `users/{uid}/records` on Firestore. Writes carry the server's time, so the rules accept them and the pull cursor is the server's clock. */
export function createRecordRemote(db: Firestore, uid: string): RecordRemote {
  const records = collection(db, "users", uid, "records");
  return {
    async pull(sinceMs) {
      const out: RemoteRecord[] = [];
      let after: DocumentSnapshot | null = null;
      for (let page = 0; page < MAX_PAGES; page++) {
        const q: Query = query(records, where("updatedAt", ">=", Timestamp.fromMillis(sinceMs)), orderBy("updatedAt"), ...(after ? [startAfter(after)] : []), limit(PAGE));
        const snap: QuerySnapshot = await getDocsFromServer(q);
        for (const d of snap.docs) {
          const data = d.data({ serverTimestamps: "estimate" });
          const parsed = RecordDocSchema.safeParse(data);
          if (!parsed.success || !RECORD_KINDS.includes(parsed.data.kind)) continue; // another version's record: left alone
          const r = parsed.data;
          out.push({ key: d.id, kind: r.kind, ref: r.ref, parent: r.parent, body: r.body, rev: r.rev, deleted: r.deleted, updatedAtMs: (data.updatedAt as Timestamp).toMillis() });
        }
        if (snap.docs.length < PAGE) break;
        after = snap.docs[snap.docs.length - 1]!;
      }
      return out;
    },
    async push({ key, kind, ref, parent, body, rev, deleted }) {
      const data: Record<string, unknown> = { kind: kind satisfies RecordKind, ref, body, rev, updatedAt: serverTimestamp() };
      if (parent !== undefined) data.parent = parent;
      if (deleted) data.deleted = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error("Record upload timed out."), { code: "timeout" })), WRITE_DEADLINE_MS);
      });
      try {
        await Promise.race([setDoc(doc(records, key), data), deadline]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
