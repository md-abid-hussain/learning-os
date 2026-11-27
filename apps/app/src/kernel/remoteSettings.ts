import { fetchAndActivate, getRemoteConfig, getString, isSupported } from "firebase/remote-config";
import { DEFAULT_PACING, parseStartOverrides, sanitizePacing, type PacingConfig } from "@learning-os/kernel";
import { getServices } from "@/auth/firebase";
import { DEFAULT_MODELS, type ModelNames } from "./firebaseAdapter";
import { setRemoteStarts } from "./startSwitches";

/**
 * Remote Config settings for the Kernel: model names and where each kind of task starts. Every value is validated, and a
 * missing, empty or bad value falls back to the code default (the bundled `DEFAULT_MODELS`, the policy table), so a bad
 * publish can never break a feature. The template is `remoteconfig.template.json` at the repo root; the owner deploys it,
 * never a session.
 */

export const REMOTE_KEYS = {
  cloudFast: "model_cloud_fast",
  cloudSmart: "model_cloud_smart",
  cloudTools: "model_cloud_tools",
  cloudDeep: "model_cloud_deep",
  tts: "model_tts",
  starts: "start_overrides",
  maxConcurrent: "cloud_max_concurrent",
  perMinute: "cloud_requests_per_minute",
  interactiveReserve: "cloud_interactive_reserve",
} as const;

/** A Gemini model id: lowercase letters, digits, dots and dashes, starting with a letter. No slashes, spaces or paths. */
const MODEL_NAME = /^[a-z][a-z0-9.-]{2,63}$/;
export const isModelName = (value: unknown): value is string => typeof value === "string" && MODEL_NAME.test(value);

/** Model names from Remote Config values (`read` returns the raw string for a key). Each bad value falls back on its own. */
export function parseModelNames(read: (key: string) => string | undefined, defaults: ModelNames = DEFAULT_MODELS): ModelNames {
  const pick = (key: string, fallback: string | undefined) => {
    const value = read(key)?.trim();
    return isModelName(value) ? value : fallback;
  };
  const cloudDeep = pick(REMOTE_KEYS.cloudDeep, defaults.cloudDeep);
  const tts = pick(REMOTE_KEYS.tts, defaults.tts);
  return {
    cloudFast: pick(REMOTE_KEYS.cloudFast, defaults.cloudFast)!,
    cloudSmart: pick(REMOTE_KEYS.cloudSmart, defaults.cloudSmart)!,
    cloudTools: pick(REMOTE_KEYS.cloudTools, defaults.cloudTools)!,
    ...(cloudDeep ? { cloudDeep } : {}),
    ...(tts ? { tts } : {}),
  };
}

/** The pacing limits from Remote Config values (`cloud_max_concurrent`, `cloud_requests_per_minute`, `cloud_interactive_reserve`); each bad value falls back on its own. */
export function parsePacing(read: (key: string) => string | undefined): PacingConfig {
  return sanitizePacing({ maxConcurrent: read(REMOTE_KEYS.maxConcurrent), perMinute: read(REMOTE_KEYS.perMinute), interactiveReserve: read(REMOTE_KEYS.interactiveReserve) });
}

let pacing: PacingConfig = DEFAULT_PACING;
/** How many cloud calls may run at once and start per minute, right now: Remote Config's where valid, else the defaults. */
export const currentPacing = (): PacingConfig => pacing;

let models: ModelNames = DEFAULT_MODELS;
/** The cloud model names in use right now: Remote Config's where valid, else the code defaults. */
export const currentModels = (): ModelNames => models;

export type RemoteStatus = "not-loaded" | "unsupported" | "failed" | "applied";
let status: RemoteStatus = "not-loaded";
/** What the last Remote Config fetch did, for the dev panel. */
export const remoteStatus = (): RemoteStatus => status;

let started = false;

/** Fetch once per page load, in the background. Never throws and never blocks the app: on any failure the code defaults stay. */
export async function loadRemoteSettings(): Promise<void> {
  if (started) return;
  started = true;
  const services = getServices();
  if (!services) return;
  try {
    if (!(await isSupported())) {
      status = "unsupported";
      return;
    }
    const config = getRemoteConfig(services.app);
    config.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 0 : 3_600_000;
    config.defaultConfig = {
      [REMOTE_KEYS.cloudFast]: DEFAULT_MODELS.cloudFast,
      [REMOTE_KEYS.cloudSmart]: DEFAULT_MODELS.cloudSmart,
      [REMOTE_KEYS.cloudTools]: DEFAULT_MODELS.cloudTools,
      [REMOTE_KEYS.cloudDeep]: DEFAULT_MODELS.cloudDeep ?? "",
      [REMOTE_KEYS.starts]: "{}",
      [REMOTE_KEYS.maxConcurrent]: String(DEFAULT_PACING.maxConcurrent),
      [REMOTE_KEYS.perMinute]: String(DEFAULT_PACING.perMinute),
      [REMOTE_KEYS.interactiveReserve]: String(DEFAULT_PACING.interactiveReserve),
    };
    await fetchAndActivate(config);
    models = parseModelNames((key) => getString(config, key));
    pacing = parsePacing((key) => getString(config, key));
    setRemoteStarts(parseStartOverrides(getString(config, REMOTE_KEYS.starts)));
    status = "applied";
  } catch {
    // Offline, throttled, or Remote Config not set up for this project: the defaults stay.
    status = "failed";
  }
}
