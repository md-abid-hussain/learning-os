import { ON_DEVICE_INPUT_BUDGET } from "./limits";
import { TASK_PROFILES, type TaskProfile } from "./policy";
import type { Env, TaskKind } from "./types";

/**
 * Runtime switches over the handoff policy's per-kind start setting. Three layers, strongest first:
 *   1. local: a developer's choice on this browser (the Device page),
 *   2. remote: Firebase Remote Config,
 *   3. the table in `policy.ts`.
 * A switch never breaks a hard limit: a kind that stays on the device cannot be forced to the cloud, and a kind the device
 * cannot do cannot be forced onto it. Such a switch is ignored (the next layer applies), never obeyed. Offline still means
 * the device; the router handles that, not this file.
 */

export type StartSetting = "device" | "cloud";
export type StartOverrides = Partial<Record<TaskKind, StartSetting>>;
export type OverrideSource = "local" | "remote";

/** Kinds the on-device model cannot do at all: conversation history, tools, search, whole documents, code execution. */
export const DEVICE_INCAPABLE: ReadonlySet<TaskKind> = new Set<TaskKind>(["chat", "agent", "research", "pack.outline", "pack.section", "pack.diagram", "pack.verify", "web.search", "web.fetch", "tutor.live", "transcribe", "live.transcribe"]);

export type RefusalReason = "stays-on-device" | "device-cannot";

/** Whether `kind` may be set to `start`; if not, why not. Setting a kind to where the table already starts it is always allowed. */
export function startRefusal(kind: TaskKind, start: StartSetting): RefusalReason | null {
  const profile = TASK_PROFILES[kind];
  if (!profile) return null;
  if (start === "cloud" && profile.staysOnDevice) return "stays-on-device";
  if (start === "device" && DEVICE_INCAPABLE.has(kind)) return "device-cannot";
  return null;
}

/** A person-readable reason for the panel and the docs. */
export const REFUSAL_WORDS: Record<RefusalReason, string> = {
  "stays-on-device": "Never leaves this device",
  "device-cannot": "The device cannot do this",
};

const isKind = (key: string): key is TaskKind => Object.prototype.hasOwnProperty.call(TASK_PROFILES, key);

/**
 * Turn unknown data (parsed JSON, storage contents) into overrides. Anything that is not a known kind set to "device" or
 * "cloud", and anything that breaks a hard limit, is dropped; the rest is kept. Never throws.
 */
export function sanitizeStartOverrides(input: unknown): StartOverrides {
  const out: StartOverrides = {};
  if (typeof input !== "object" || input === null || Array.isArray(input)) return out;
  for (const [kind, value] of Object.entries(input)) {
    if (!isKind(kind) || (value !== "device" && value !== "cloud")) continue;
    if (startRefusal(kind, value) !== null) continue;
    out[kind] = value;
  }
  return out;
}

/** The same for a JSON string (a Remote Config value). Bad JSON gives no overrides. */
export function parseStartOverrides(json: string | null | undefined): StartOverrides {
  if (!json) return {};
  try {
    return sanitizeStartOverrides(JSON.parse(json));
  } catch {
    return {};
  }
}

export interface ResolvedStart {
  start: StartSetting;
  /** Absent when the table decides. */
  source?: OverrideSource;
}

/**
 * The kinds a switch pins to the device, whether or not that differs from the table. `resolveStarts` drops a switch equal to the
 * table (it changes nothing about where the task starts), but a person who sets a device kind to "Device" is saying "do not move
 * this one, even if the device is slow", so the router needs to know about it.
 */
export function pinnedToDevice(layers: { local?: unknown; remote?: unknown }): TaskKind[] {
  const local = sanitizeStartOverrides(layers.local);
  const remote = sanitizeStartOverrides(layers.remote);
  return (Object.keys(TASK_PROFILES) as TaskKind[]).filter((kind) => (local[kind] ?? remote[kind]) === "device");
}

/** The resolved override for each kind that has one. What the router sees in `Env.starts`. */
export type ResolvedStarts = Partial<Record<TaskKind, { start: StartSetting; source: OverrideSource }>>;

/**
 * Layer the overrides: local over remote over the table. Both inputs are sanitised again, so a caller cannot get a
 * forbidden switch through. An override equal to the table's own setting is dropped: it changes nothing and should not
 * show as an override.
 */
export function resolveStarts(layers: { local?: unknown; remote?: unknown }): ResolvedStarts {
  const local = sanitizeStartOverrides(layers.local);
  const remote = sanitizeStartOverrides(layers.remote);
  const out: ResolvedStarts = {};
  for (const kind of Object.keys(TASK_PROFILES) as TaskKind[]) {
    const pick: [StartSetting | undefined, OverrideSource] = local[kind] ? [local[kind], "local"] : [remote[kind], "remote"];
    const [start, source] = pick;
    if (start && start !== TASK_PROFILES[kind].start) out[kind] = { start, source };
  }
  return out;
}

/** What `kind` starts on, after overrides, and who decided. */
export function startFor(kind: TaskKind, env: Pick<Env, "starts">): ResolvedStart {
  const forced = env.starts?.[kind];
  // Checked again here: a hand-built Env must not get past a hard limit either.
  if (forced && startRefusal(kind, forced.start) === null && forced.start !== TASK_PROFILES[kind].start) return { start: forced.start, source: forced.source };
  return { start: TASK_PROFILES[kind].start };
}

const DEVICE_DEFAULTS = { deviceInputTokens: ON_DEVICE_INPUT_BUDGET.web, deviceOutputTokens: 700 };

/**
 * The profile the router and the Kernel use for a kind: the table's, with a switch to the device applied. A cloud kind set
 * to the device takes the ordinary on-device limits (and does not move to the cloud by itself afterwards, so a switch tests
 * the device honestly). A device kind set to the cloud keeps its table profile: the router sends it to the cloud while the
 * cloud is reachable and falls back to those device limits when it is not (offline still means the device).
 */
export function effectiveProfile(kind: TaskKind, env: Pick<Env, "starts">): TaskProfile {
  const base = TASK_PROFILES[kind];
  return startFor(kind, env).start === "device" && base.start === "cloud" ? { ...base, start: "device", ...DEVICE_DEFAULTS } : base;
}

/** True when a switch sends a kind the table starts on the device to the cloud. */
export const isForcedToCloud = (kind: TaskKind, env: Pick<Env, "starts">): boolean => TASK_PROFILES[kind].start === "device" && startFor(kind, env).start === "cloud";
