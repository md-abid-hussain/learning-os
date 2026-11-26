import { useEffect, useState } from "react";
import type { Pack } from "@learning-os/schema";
import { getServices } from "@/auth/firebase";
import { db as device } from "@/data/db";
import { downloadPack } from "../lib/cloudStore";
import { learnerRepo } from "../lib/classPacks";
import { getExamStore, type StoredTest } from "./local";
import { getTest } from "./tests";

export type TestLoad =
  | { status: "loading" }
  | { status: "ready"; test: StoredTest; pack: Pack }
  /** The test, or its pack, is not on this device and there is no network to fetch it. */
  | { status: "not-downloaded" }
  | { status: "missing" };

const hasQuestions = (pack: Pack | undefined, ids: readonly string[]): pack is Pack => Boolean(pack) && ids.every((id) => pack!.questions.some((q) => q.id === id));

/** The pack a test draws from: the copy on this device when it holds every question of the test, else the class's published version. */
export async function packForTest(uid: string, classId: string, test: StoredTest): Promise<Pack | null> {
  const local = (await device.packs.get(test.packId))?.pack as Pack | undefined;
  if (hasQuestions(local, test.questionIds)) return local;
  const db = getServices()?.db;
  if (!db) return null;
  await downloadPack({ db, uid, repo: learnerRepo(classId) }, classId, test.packId, test.version).catch(() => undefined);
  const again = (await device.packs.get(test.packId))?.pack as Pack | undefined;
  return hasQuestions(again, test.questionIds) ? again : null;
}

/**
 * A test and the pack it was drawn from, ready to open. Reads this device first, so a downloaded test opens with the network
 * off; only a test or pack that is not here yet is fetched. A fetched test is kept on the device.
 */
export function useTest(classId: string, testId: string, uid: string, signedInKnown = true): TestLoad {
  const [state, setState] = useState<{ key: string; load: TestLoad }>({ key: "", load: { status: "loading" } });
  const key = `${classId}|${testId}|${uid}`;
  useEffect(() => {
    // After a reload the person is not known for a moment. Looking the test up before then finds no learner to read it for and
    // would say "not on this device" about work that is there: wait until it is known.
    if (!signedInKnown) return;
    let live = true;
    const done = (load: TestLoad) => live && setState({ key, load });
    (async () => {
      const store = getExamStore();
      let test = await store.getTest(classId, testId);
      const db = getServices()?.db;
      if (!test && db) {
        const remote = await getTest(db, classId, testId).catch(() => null);
        if (remote) {
          await store.putTest(classId, remote, Date.now());
          test = await store.getTest(classId, testId);
        }
      }
      if (!test) return done(navigator.onLine ? { status: "missing" } : { status: "not-downloaded" });
      const pack = uid ? await packForTest(uid, classId, test) : null;
      done(pack ? { status: "ready", test, pack } : { status: "not-downloaded" });
    })().catch(() => done({ status: "not-downloaded" }));
    return () => {
      live = false;
    };
  }, [key, classId, testId, uid, signedInKnown]);
  return signedInKnown && state.key === key ? state.load : { status: "loading" };
}
