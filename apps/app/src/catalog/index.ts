import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where, writeBatch } from "firebase/firestore";
import { getServices } from "@/auth/firebase";
import { db } from "@/data/db";
import { setConceptProvider } from "@/features/course/lib/build";
import { createCatalogProvider } from "./provider";
import { coursePicture, findCatalogCourses, getCatalogCourse, listCatalogCourses, type CoursePicture, type CatalogCourseIO, type CatalogCourseListing } from "./courses";
import { createCatalogStore, type CatalogIO, type CatalogStore } from "./store";

export { createCatalogStore, parseCatalogTopic } from "./store";
export { parseCatalogBody, type CatalogBody } from "./body";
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

/**
 * Plug the catalog into every unit build (the Pack Builder's concept provider): look up before writing a concept, publish
 * after. The builder names a course by its title; the course's own subject and level are looked up from it.
 */
export function installCatalogProvider(): void {
  const store = getCatalog();
  if (!store) return;
  setConceptProvider(
    createCatalogProvider(store, async (title) => {
      const rows = await db.courses.toArray();
      // The builder names the course by its title, or (newer builds) by its subject: either finds it, newest first.
      const sorted = rows.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
      return (sorted.find((r) => r.course?.title === title || r.title === title) ?? sorted.find((r) => r.course?.subject === title))?.course;
    }),
  );
}

/** Catalog courses on Firestore (guests too). Null when Firebase is not configured. */
export function getCatalogCourseIO(): CatalogCourseIO | null {
  const services = getServices();
  if (!services) return null;
  const { db, auth } = services;
  return {
    uid: () => auth.currentUser?.uid ?? null,
    async get(path) {
      const snap = await getDoc(doc(db, path));
      return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    },
    async find(field, value, max) {
      const q = query(collection(db, "catalogCourses"), field === "words" ? where("words", "array-contains", value) : where("subjectKey", "==", value), limit(Math.min(max, 50)));
      return (await getDocs(q)).docs.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }));
    },
    async list(max) {
      return (await getDocs(query(collection(db, "catalogCourses"), limit(Math.min(max, 50))))).docs.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }));
    },
    async commitCourse({ key, course, quota }) {
      const uid = auth.currentUser?.uid;
      if (!uid) throw new Error("not signed in");
      const batch = writeBatch(db);
      batch.set(doc(db, `catalogCourses/${key}`), course);
      batch.set(doc(db, `catalogCourseQuota/${uid}`), quota);
      await batch.commit();
    },
    now: () => serverTimestamp(),
  };
}

/** Catalog courses for a subject or a search term, with "N of M units ready" (for New course's "Or start from the catalog"). */
export async function searchCatalogCourses(term: string): Promise<CatalogCourseListing[]> {
  const io = getCatalogCourseIO();
  const store = getCatalog();
  return io && store ? findCatalogCourses(io, store, term) : [];
}

/** The catalog's first page of courses (Courses, New course before a search). */
export async function browseCatalogCourses(max = 12): Promise<CatalogCourseListing[]> {
  const io = getCatalogCourseIO();
  const store = getCatalog();
  return io && store ? listCatalogCourses(io, store, max) : [];
}

/** A catalog course's picture (from one of its ready topics), or null. */
export async function catalogCoursePicture(listing: Pick<CatalogCourseListing, "pictureKeys">): Promise<CoursePicture | null> {
  const store = getCatalog();
  return store ? coursePicture(store, listing) : null;
}

/** One catalog course with its readiness, or null. */
export async function catalogCourse(key: string): Promise<CatalogCourseListing | null> {
  const io = getCatalogCourseIO();
  const store = getCatalog();
  return io && store ? getCatalogCourse(io, store, key) : null;
}

export { catalogCourseRoute, draftFromCatalogCourse, publishCatalogCourse, outlineOf, type CatalogCourse, type CatalogCourseListing, type CoursePicture } from "./courses";
