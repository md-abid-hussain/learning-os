import { useSyncExternalStore } from "react";
import { pinnedToDevice, resolveStarts, sanitizeStartOverrides, type ResolvedStarts, type StartOverrides } from "@learning-os/kernel";
import { storage } from "./storage";

/**
 * Where each kind of task starts, switched at runtime. Two layers sit over the Kernel's policy table: this browser's own
 * choices (set on the Device page, kept in this browser only) and Remote Config's. The Kernel's `resolveStarts` does the
 * layering and enforces the hard limits; this file only holds the two inputs.
 */

const LOCAL_KEY = "learningOs.startSwitches.v1";
const PANEL_KEY = "learningOs.devPanel.v1";

function readLocal(): StartOverrides {
  const raw = storage.get(LOCAL_KEY);
  if (!raw) return {};
  try {
    return sanitizeStartOverrides(JSON.parse(raw));
  } catch {
    return {};
  }
}

let local: StartOverrides = readLocal();
let remote: StartOverrides = {};
let resolved: ResolvedStarts = resolveStarts({ local, remote });
let pinned = pinnedToDevice({ local, remote });
const listeners = new Set<() => void>();

function recompute() {
  resolved = resolveStarts({ local, remote });
  pinned = pinnedToDevice({ local, remote });
  for (const listener of listeners) listener();
}

/** What the Kernel's environment carries: the layered switches, validated. */
export const currentStarts = (): ResolvedStarts => resolved;
/** The kinds set to "Device", including those where that is the table's own start. */
export const currentPinned = () => pinned;
export const localStarts = (): StartOverrides => local;
export const remoteStarts = (): StartOverrides => remote;

/** Set (or, with `null`, clear) this browser's choice for one kind of task. Takes effect on the next task. */
export function setLocalStart(kind: keyof StartOverrides, start: "device" | "cloud" | null): void {
  const next = { ...local };
  if (start === null) delete next[kind];
  else next[kind] = start;
  local = sanitizeStartOverrides(next);
  if (Object.keys(local).length === 0) storage.remove(LOCAL_KEY);
  else storage.set(LOCAL_KEY, JSON.stringify(local));
  recompute();
}

export function clearLocalStarts(): void {
  local = {};
  storage.remove(LOCAL_KEY);
  recompute();
}

/** Called by the Remote Config loader with already-validated values. */
export function setRemoteStarts(overrides: StartOverrides): void {
  remote = sanitizeStartOverrides(overrides);
  recompute();
}

/** Re-render when the switches change. */
export function useStartSwitches(): ResolvedStarts {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => resolved,
  );
}

/**
 * The switch panel is for developers: always in a development build, and in a production build only after the Device page
 * has been opened once with `?devtools=1` (kept in this browser). The switches are harmless to anyone: a switch can never
 * break a hard limit, and offline still means the device.
 */
export function devPanelEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    if (new URLSearchParams(location.search).get("devtools") === "1") storage.set(PANEL_KEY, "on");
  } catch {
    // No location (a test): the stored flag alone decides.
  }
  return storage.get(PANEL_KEY) === "on";
}
