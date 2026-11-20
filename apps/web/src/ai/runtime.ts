import { useSyncExternalStore } from "react";
import {
  classifyDeviceSpeed,
  createKernel,
  type DeviceState,
  type Env,
  type Kernel,
  type Trace,
} from "@learning-os/kernel";
import { getServices } from "../firebase";
import { createFirebaseAdapter, DEFAULT_MODELS, type FirebaseAdapter } from "./firebaseAdapter";

export type DeviceStatus = "checking" | "unsupported" | "downloadable" | "downloading" | "ready";

export interface RuntimeState {
  device: DeviceStatus;
  downloadProgress: number;
  deviceSpeed: Env["deviceSpeed"];
  online: boolean;
  queued: number;
  traces: Trace[];
}

let state: RuntimeState = {
  device: "checking",
  downloadProgress: 0,
  deviceSpeed: "unknown",
  online: navigator.onLine,
  queued: 0,
  traces: [],
};
const listeners = new Set<() => void>();
function set(patch: Partial<RuntimeState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function useRuntime(): RuntimeState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

const toKernelDevice = (status: DeviceStatus): DeviceState =>
  status === "ready" ? "ready" : status === "downloading" ? "downloading" : "unavailable";

/** What the Kernel sees. Workspace policy and budget arrive with workspace settings in wave 4. */
function currentEnv(): Env {
  return {
    platform: "web",
    online: state.online,
    device: toKernelDevice(state.device),
    deviceSpeed: state.deviceSpeed,
    policyDeviceOnly: false,
    cloudBudgetExhausted: false,
  };
}

let adapter: FirebaseAdapter | null = null;
let kernel: Kernel | null = null;

/** The app's one Kernel. Null until Firebase is configured. */
export function getKernel(): Kernel | null {
  if (kernel) return kernel;
  const services = getServices();
  if (!services) return null;
  adapter = createFirebaseAdapter(services.ai, () => DEFAULT_MODELS);
  kernel = createKernel({
    adapter,
    env: currentEnv,
    onTrace: (trace) => {
      const patch: Partial<RuntimeState> = { traces: [trace, ...state.traces].slice(0, 50) };
      // The first streamed on-device answer tells us how fast this device really is.
      if (trace.target === "device" && trace.firstChunkMs !== null && state.deviceSpeed === "unknown") {
        patch.deviceSpeed = classifyDeviceSpeed(trace.firstChunkMs);
      }
      set(patch);
    },
  });
  return kernel;
}

type Availability = "available" | "downloadable" | "downloading" | "unavailable";
interface LanguageModelGlobal {
  availability(options?: object): Promise<Availability>;
}

/**
 * Read-only status check of Chrome's built-in model. Inference itself always goes through
 * Firebase AI Logic; this only tells the UI whether the device can tutor locally.
 */
export async function refreshDeviceStatus(): Promise<void> {
  const api = (globalThis as { LanguageModel?: LanguageModelGlobal }).LanguageModel;
  if (!api) return set({ device: "unsupported" });
  try {
    const availability = await api.availability({ expectedOutputs: [{ type: "text", languages: ["en"] }] });
    set({
      device:
        availability === "available" ? "ready" : availability === "downloading" ? "downloading" : availability === "downloadable" ? "downloadable" : "unsupported",
    });
  } catch {
    set({ device: "unsupported" });
  }
}

/** Start the on-device model download. Call from a click: Chrome requires a user gesture. */
export async function prepareDevice(): Promise<void> {
  getKernel();
  if (!adapter) return;
  set({ device: "downloading", downloadProgress: 0 });
  try {
    await adapter.prepareDevice((fraction) => set({ downloadProgress: fraction }));
    set({ device: "ready", downloadProgress: 1 });
  } catch {
    await refreshDeviceStatus();
  }
}

export async function refreshQueue(): Promise<void> {
  const k = getKernel();
  if (k) set({ queued: await k.queued() });
}

addEventListener("online", async () => {
  set({ online: true });
  await getKernel()?.drain();
  await refreshQueue();
});
addEventListener("offline", () => set({ online: false }));
