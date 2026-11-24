import { useCallback, useEffect, useMemo, useState } from "react";
import type { Firestore } from "firebase/firestore";
import type { Role } from "@learning-os/schema";
import { useAuth } from "@/auth/AuthProvider";
import { getServices } from "@/auth/firebase";
import { createBatch, createGroupWorkspace, listBatches, listMyGroups, type BatchRow, type Membership, type Person } from "./groups";

/*
 * A class is a group workspace (the data model keeps workspaces, roles and batches; the screens say "class", "teacher" and
 * "learner"). Every class has one batch called "Everyone": assignments and tests are written against batches, so a learner
 * who joins through the class link is put in it and sees what is assigned to the whole class.
 */

export const EVERYONE = "Everyone";

/** The class's "Everyone" batch (the first batch by that name, else the first batch). Null when the class has none yet. */
export async function everyoneBatch(db: Firestore, classId: string): Promise<BatchRow | null> {
  const batches = await listBatches(db, classId);
  return batches.find((b) => b.name === EVERYONE) ?? batches[0] ?? null;
}

/** Create a class: the workspace, then its "Everyone" batch. A failure of the second step is repaired the next time it is needed. */
export async function createClass(db: Firestore, person: Person, name: string): Promise<{ membership: Membership; everyone: BatchRow | null }> {
  const membership = await createGroupWorkspace(db, person, name, "group");
  const everyone = await createBatch(db, person, membership.id, EVERYONE).catch(() => null);
  return { membership, everyone };
}

export const ROLE_WORD: Record<Role, string> = { owner: "Owner", admin: "Admin", teacher: "Teacher", learner: "Learner" };
export const isStaff = (role: Role) => role !== "learner";

export interface Classes {
  classes: Membership[];
  status: "off" | "loading" | "ready" | "error";
  reload(): void;
}

/**
 * The classes this person belongs to: one collection-group read when they sign in and after they create or join one.
 * A guest belongs to none (the rules keep guests out of workspaces), so nothing is read for them.
 */
export function useClasses(): Classes {
  const { user, status } = useAuth();
  const uid = status === "ready" && user && !user.isAnonymous ? user.uid : null;
  const [state, setState] = useState<{ uid: string | null; classes: Membership[]; status: Classes["status"] }>({ uid: null, classes: [], status: "off" });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const services = getServices();
    if (!uid || !services) return;
    let alive = true;
    listMyGroups(services.db, uid).then(
      (classes) => alive && setState({ uid, classes, status: "ready" }),
      () => alive && setState((s) => ({ uid, classes: s.uid === uid ? s.classes : [], status: "error" })),
    );
    return () => {
      alive = false;
    };
  }, [uid, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  return useMemo<Classes>(() => {
    if (!uid) return { classes: [], status: "off", reload };
    if (state.uid !== uid) return { classes: [], status: "loading", reload };
    return { classes: state.classes, status: state.status, reload };
  }, [uid, state, reload]);
}

/** Who the person is, for the rules' `uid` and the name other people see (never an email address). */
export function usePerson(): { db: Firestore | null; person: Person } {
  const { user } = useAuth();
  return { db: getServices()?.db ?? null, person: { uid: user?.uid ?? "", displayName: user?.displayName, isAnonymous: user?.isAnonymous ?? true } };
}
