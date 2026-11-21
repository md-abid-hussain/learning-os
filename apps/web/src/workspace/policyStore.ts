import { useSyncExternalStore } from "react";
import type { Role } from "@learning-os/schema";
import { cloudRunsToday, useMeterVersion } from "@/ai/shareMeter";
import { storage } from "@/lib/storage";
import { DEFAULT_WORKSPACE_POLICY, cloudLimitReached, cloudRunsLeft, normalizePolicy, type WorkspacePolicy } from "./policy";

/**
 * The policy of the workspace the person is working in, held where the Kernel's environment can read it without a screen.
 * `PolicySync` (in the shell) fills it from the workspace document; the runtime reads it for `policyDeviceOnly` and
 * `cloudBudgetExhausted`; screens read it to tell a learner what is switched off and why.
 *
 * The last policy read is kept on this device per workspace, so a device-only workspace stays device-only offline and
 * between visits until the next read. A Personal workspace has no policy.
 */

export interface PolicyState {
  workspaceId: string | null;
  role: Role;
  policy: WorkspacePolicy;
  /** `loading` until the first read (or cache) for this workspace lands. */
  status: "loading" | "ready";
}

const CACHE_PREFIX = "learning-os:policy:";
export const cacheKey = (workspaceId: string) => `${CACHE_PREFIX}${workspaceId}`;

/** What this device last saw for the workspace, or null. Tolerates anything stored there. */
export function readCachedPolicy(workspaceId: string): WorkspacePolicy | null {
  const raw = storage.get(cacheKey(workspaceId));
  if (!raw) return null;
  try {
    const parsed = normalizePolicy(JSON.parse(raw));
    return parsed;
  } catch {
    return null;
  }
}

const EMPTY: PolicyState = { workspaceId: null, role: "learner", policy: DEFAULT_WORKSPACE_POLICY, status: "loading" };
let state: PolicyState = EMPTY;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** The current state, for the Kernel's environment and for tests. */
export const getPolicyState = (): PolicyState => state;

/** Start (or restart) following a workspace. Uses the cached policy straight away when there is one. */
export function followWorkspace(workspaceId: string, role: Role, personal: boolean): void {
  if (state.workspaceId === workspaceId && state.role === role) return;
  const cached = personal ? null : readCachedPolicy(workspaceId);
  state = { workspaceId, role, policy: cached ?? DEFAULT_WORKSPACE_POLICY, status: personal || cached ? "ready" : "loading" };
  emit();
}

/** A policy was read from the server, or just saved by an Owner or Admin. */
export function setWorkspacePolicy(workspaceId: string, policy: WorkspacePolicy): void {
  if (state.workspaceId !== workspaceId) return;
  storage.set(cacheKey(workspaceId), JSON.stringify(policy));
  state = { ...state, policy, status: "ready" };
  emit();
}

/** The read failed and there is nothing cached: the screens stop waiting and the defaults apply. */
export function policyReadFailed(workspaceId: string): void {
  if (state.workspaceId !== workspaceId || state.status === "ready") return;
  state = { ...state, status: "ready" };
  emit();
}

/** Sign-out: nothing of the previous person's workspace is kept in memory. */
export function clearPolicyState(): void {
  state = EMPTY;
  emit();
}

/** What the Kernel needs, worked out now: device-only, and whether this learner has used up today's cloud allowance. */
export function kernelPolicy(now = Date.now()): { policyDeviceOnly: boolean; cloudBudgetExhausted: boolean } {
  return {
    policyDeviceOnly: state.policy.deviceOnly,
    cloudBudgetExhausted: cloudLimitReached(state.policy, state.role, cloudRunsToday(now)),
  };
}

export interface PolicyView extends PolicyState {
  /** Cloud runs left today for this learner under a limit, or null when no limit applies. */
  runsLeft: number | null;
  limitReached: boolean;
}

/** The policy as a screen sees it. Re-renders when the policy changes and after every counted AI run. */
export function usePolicy(): PolicyView {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
  useMeterVersion();
  const used = cloudRunsToday(Date.now());
  return { ...current, runsLeft: cloudRunsLeft(current.policy, current.role, used), limitReached: cloudLimitReached(current.policy, current.role, used) };
}
