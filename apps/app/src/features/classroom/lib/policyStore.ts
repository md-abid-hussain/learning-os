import { useSyncExternalStore } from "react";
import type { Role } from "@learning-os/schema";
import { dayKey, useMeterVersion } from "@/kernel/shareMeter";
import { classOfPack } from "./classPackRegistry";
import { DEFAULT_WORKSPACE_POLICY, cloudLimitReached, cloudRunsLeft, normalizePolicy, type WorkspacePolicy } from "./policy";

/*
 * Class policy. Each class an Owner or Admin runs can keep AI on the device and cap how much cloud each learner may use. The
 * policies of the classes this person belongs to are held here where the Kernel's environment can read them without a screen
 * (`kernelPolicy`). A policy applies while the person works on that class: its page, a unit it assigned, or its course.
 * The last policy read is kept on this device per class, so a device-only class stays device-only offline until the next read.
 */

export interface ClassPolicy {
  role: Role;
  policy: WorkspacePolicy;
}

const CACHE_PREFIX = "los.classpolicy.";
/** The policy kept on this device is kept per person: on a shared device one person's classes are not another's. */
export const cacheKey = (classId: string, owner: string | null = uid) => `${CACHE_PREFIX}${owner ?? "-"}.${classId}`;

/** What this device last saw for the class, or null. Tolerates anything stored there. */
export function readCachedPolicy(classId: string): WorkspacePolicy | null {
  if (uid === null) return null;
  try {
    const raw = localStorage.getItem(cacheKey(classId));
    return raw ? normalizePolicy(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

let policies = new Map<string, ClassPolicy>();
let uid: string | null = null;
let version = 0;
const listeners = new Set<() => void>();
const emit = () => {
  version += 1;
  listeners.forEach((l) => l());
};

export const getClassPolicy = (classId: string): ClassPolicy | undefined => policies.get(classId);

/** Who is signed in, so a unit in the URL can be matched to its class. */
export function setPolicyOwner(next: string | null): void {
  if (uid === next) return;
  const switched = uid !== null && next !== null;
  uid = next;
  if (next === null || switched) clearPolicies();
  if (next !== null) {
    pruneOldCounters();
    dropUnownedPolicyCache();
    seedFromCache();
  }
}

/**
 * Put what this device last saw of each class policy in memory at once, before the class list has loaded, so a screen asking
 * "is this class device-only?" in that moment is not told "no". The role is not kept with the cache, so it starts as the
 * strictest (learner) and the class list corrects it.
 */
export function seedFromCache(): void {
  try {
    let added = false;
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      const mine = `${CACHE_PREFIX}${uid}.`;
      if (!k?.startsWith(mine)) continue;
      const classId = k.slice(mine.length);
      const cached = readCachedPolicy(classId);
      if (cached && !policies.has(classId)) {
        policies.set(classId, { role: "learner", policy: cached });
        added = true;
      }
    }
    if (added) emit();
  } catch {
    // No storage: the policies are read from the server as before.
  }
}

/** Policies kept before the cache was per person (`los.classpolicy.<class>`, no person in the key) belong to nobody now: removed. */
export function dropUnownedPolicyCache(): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k?.startsWith(CACHE_PREFIX) && !k.slice(CACHE_PREFIX.length).includes(".")) localStorage.removeItem(k);
    }
  } catch {
    // Left in place; they are never read.
  }
}

/** Each day starts a new counter per class; the old days' counters are of no use, so they are removed. */
export function pruneOldCounters(now = Date.now()): void {
  try {
    const today = dayKey(now);
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k?.startsWith("los.classcloud.") && k.slice(k.lastIndexOf(".") + 1) !== today) localStorage.removeItem(k);
    }
  } catch {
    // Left in place; they are small.
  }
}

/** A policy was read from the server, or just saved by an Owner or Admin. */
export function setClassPolicy(classId: string, role: Role, policy: WorkspacePolicy): void {
  policies.set(classId, { role, policy });
  try {
    if (uid === null) throw new Error("nobody signed in");
    localStorage.setItem(cacheKey(classId), JSON.stringify(policy));
  } catch {
    // The policy still applies in memory.
  }
  emit();
}

/** The read failed: the policy kept on this device (if any) stays in force. */
export function adoptCachedPolicy(classId: string, role: Role): void {
  const have = policies.get(classId);
  if (have) {
    // Seeded from the cache before the class list loaded (as the strictest role): the list now says what the role really is.
    if (have.role !== role) {
      policies.set(classId, { ...have, role });
      emit();
    }
    return;
  }
  const cached = readCachedPolicy(classId);
  if (cached) {
    policies.set(classId, { role, policy: cached });
    emit();
  }
}

/** Sign-out: nothing of the previous person's classes is kept in memory. */
export function clearPolicies(): void {
  policies = new Map();
  emit();
}

const countKey = (classId: string, now: number) => `los.classcloud.${uid ?? ""}.${classId}.${dayKey(now)}`;

/** Cloud runs counted for this class today on this device (the limit is per class, not for the person's whole day). */
export function classCloudToday(classId: string, now = Date.now()): number {
  try {
    return Number(localStorage.getItem(countKey(classId, now)) ?? 0) || 0;
  } catch {
    return 0;
  }
}

/** A cloud run just finished: it counts for the class being worked on, if any. */
export function noteCloudRun(classId: string | null = activeClassId(), now = Date.now()): void {
  if (!classId) return;
  try {
    localStorage.setItem(countKey(classId, now), String(classCloudToday(classId, now) + 1));
  } catch {
    // Not counted; the limit is a guide.
  }
  emit();
}

/** The class the person is working on right now, from where they are in the app. Null for their own work. */
export function activeClassId(location: Pick<Location, "pathname" | "search"> = window.location): string | null {
  const { pathname, search } = location;
  if (pathname.startsWith("/classroom")) return new URLSearchParams(search).get("c");
  const course = /^\/course\/(class-[^/]+)/.exec(pathname);
  if (course) return course[1]!.slice("class-".length);
  const pack = /^\/study\/([^/]+)/.exec(pathname);
  if (pack && uid) return classOfPack(uid, decodeURIComponent(pack[1]!));
  return null;
}

/** What the Kernel needs, worked out now: device-only for the class being worked on, and whether this learner used up that class's cloud allowance. */
export function kernelPolicy(classId: string | null = activeClassId(), now = Date.now()): { policyDeviceOnly: boolean; cloudBudgetExhausted: boolean } {
  if (!classId) return { policyDeviceOnly: false, cloudBudgetExhausted: false };
  // Fails closed: a class whose policy has not been read (and was never kept on this device) is treated as device-only.
  const cached = policies.get(classId)?.policy ?? readCachedPolicy(classId);
  if (!cached) return { policyDeviceOnly: true, cloudBudgetExhausted: false };
  const entry = policies.get(classId) ?? { role: "learner" as Role, policy: cached };
  return { policyDeviceOnly: entry.policy.deviceOnly, cloudBudgetExhausted: cloudLimitReached(entry.policy, entry.role, classCloudToday(classId, now)) };
}

export interface PolicyView {
  policy: WorkspacePolicy;
  role: Role | null;
  /** Cloud runs left today for this learner under a limit, or null when no limit applies. */
  runsLeft: number | null;
  limitReached: boolean;
}

/** The policy of one class as a screen sees it. Re-renders when it changes and after every counted AI run. */
export function useClassPolicy(classId: string | null): PolicyView {
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
  );
  useMeterVersion();
  const entry = classId ? policies.get(classId) : undefined;
  const policy = entry?.policy ?? DEFAULT_WORKSPACE_POLICY;
  const used = classId ? classCloudToday(classId) : 0;
  const role = entry?.role ?? null;
  return { policy, role, runsLeft: role ? cloudRunsLeft(policy, role, used) : null, limitReached: role ? cloudLimitReached(policy, role, used) : false };
}
