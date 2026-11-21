import { useEffect, useState } from "react";
import type { Pack } from "@learning-os/schema";
import { getServices } from "@/firebase";
import { getOnePack } from "@/packs/cloud";
import { getPackRepository } from "@/packs/store";
import { getExamStore, type StoredTest } from "./local";
import { getTest } from "./tests";

export type TestLoad =
  | { status: "loading" }
  | { status: "ready"; test: StoredTest; pack: Pack }
  /** The test, or its pack, is not on this device and there is no network to fetch it. */
  | { status: "not-downloaded" }
  | { status: "missing" };

/**
 * A test and the pack it was drawn from, ready to open. Reads this device first, so a downloaded test opens with the network
 * off; only a test or pack that is not here yet is fetched. A fetched test is kept on the device.
 */
export function useTest(workspaceId: string, testId: string, uid: string): TestLoad {
  const [state, setState] = useState<{ key: string; load: TestLoad }>({ key: "", load: { status: "loading" } });
  const key = `${workspaceId}|${testId}|${uid}`;
  useEffect(() => {
    let live = true;
    const done = (load: TestLoad) => live && setState({ key, load });
    (async () => {
      const store = getExamStore();
      let test = await store.getTest(workspaceId, testId);
      const db = getServices()?.db;
      if (!test && db) {
        const remote = await getTest(db, workspaceId, testId).catch(() => null);
        if (remote) {
          await store.putTest(workspaceId, remote, Date.now());
          test = await store.getTest(workspaceId, testId);
        }
      }
      if (!test) return done(navigator.onLine ? { status: "missing" } : { status: "not-downloaded" });
      const repo = getPackRepository();
      let stored = await repo.get(workspaceId, test.packId, test.version);
      if (!stored && uid) {
        await getOnePack(uid, workspaceId, test.packId, test.version).catch(() => undefined);
        stored = await repo.get(workspaceId, test.packId, test.version);
      }
      done(stored ? { status: "ready", test, pack: stored.pack } : { status: "not-downloaded" });
    })().catch(() => done({ status: "not-downloaded" }));
    return () => {
      live = false;
    };
  }, [key, workspaceId, testId, uid]);
  return state.key === key ? state.load : { status: "loading" };
}
