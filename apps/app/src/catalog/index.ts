import { doc, getDoc, serverTimestamp, setDoc, writeBatch } from "firebase/firestore";
import { getServices } from "@/auth/firebase";
import { createCatalogStore, type CatalogIO, type CatalogStore } from "./store";

export { createCatalogStore, parseCatalogTopic, shareableBlock } from "./store";
export { matchTopic, titleSimilarity, type TopicMatch } from "./match";
export type { CatalogIO, CatalogStore, CatalogTopic, PublishInput, PublishResult } from "./store";

/** The catalog on Firestore, through the signed-in user (a guest too). Null when Firebase is not configured. */
function firestoreIO(): CatalogIO | null {
  const services = getServices();
  if (!services) return null;
  const { db, auth } = services;
  return {
    uid: () => auth.currentUser?.uid ?? null,
    async get(path) {
      const snap = await getDoc(doc(db, path));
      return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    },
    async commitPublish({ key, entry, subjectKey, index, quota }) {
      const uid = auth.currentUser?.uid;
      if (!uid) throw new Error("not signed in");
      const batch = writeBatch(db);
      batch.set(doc(db, `catalog/${key}`), entry);
      batch.set(doc(db, `catalogIndex/${subjectKey}`), index, { merge: true });
      batch.set(doc(db, `catalogQuota/${uid}`), quota);
      await batch.commit();
    },
    async setReport(path, data) {
      await setDoc(doc(db, path), data);
    },
    now: () => serverTimestamp(),
  };
}

let store: CatalogStore | null | undefined;

/** The app's one catalog store. Null without Firebase (then every topic is written on the device or in the cloud as before). */
export function getCatalog(): CatalogStore | null {
  if (store === undefined) {
    const io = firestoreIO();
    store = io ? createCatalogStore(io) : null;
  }
  return store;
}
