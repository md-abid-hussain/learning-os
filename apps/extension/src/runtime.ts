import { createKernel, type DeviceState, type Env, type Kernel, type Task } from "@learning-os/kernel";
import { createFirebaseAdapter, DEFAULT_MODELS, type FirebaseAdapter } from "../../app/src/kernel/firebaseAdapter";
import { getServices, type AppCheckState } from "./firebase";

export type DeviceStatus = "checking" | "unsupported" | "downloadable" | "downloading" | "ready";

let device: DeviceStatus = "checking";
let kernel: Kernel | null = null;
let adapter: FirebaseAdapter | null = null;

interface LanguageModelGlobal {
  availability(options?: object): Promise<"available" | "downloadable" | "downloading" | "unavailable">;
}

/** Read-only check of Chrome's built-in model. Inference itself always goes through Firebase AI Logic. */
export async function refreshDevice(): Promise<DeviceStatus> {
  const api = (globalThis as { LanguageModel?: LanguageModelGlobal }).LanguageModel;
  if (!api) return (device = "unsupported");
  try {
    const availability = await api.availability({ expectedOutputs: [{ type: "text", languages: ["en"] }] });
    device = availability === "available" ? "ready" : availability === "downloading" ? "downloading" : availability === "downloadable" ? "downloadable" : "unsupported";
  } catch {
    device = "unsupported";
  }
  return device;
}

const toKernelDevice = (status: DeviceStatus): DeviceState => (status === "ready" ? "ready" : status === "downloading" ? "downloading" : "unavailable");

/** The extension does not know the learner's workspace policy, so it assumes the strictest: text stays on the device unless the learner chooses the cloud for that one request. */
function currentEnv(): Env {
  return { platform: "web", online: navigator.onLine, device: toKernelDevice(device), deviceSpeed: "unknown", policyDeviceOnly: false, cloudBudgetExhausted: false };
}

export function appCheckState(): AppCheckState | "unconfigured" {
  return getServices()?.appCheck ?? "unconfigured";
}

/** The one Kernel of the side panel. Null until the Firebase configuration is built in. */
export function getKernel(): Kernel | null {
  if (kernel) return kernel;
  const services = getServices();
  if (!services) return null;
  adapter = createFirebaseAdapter(services.ai, () => DEFAULT_MODELS);
  kernel = createKernel({ adapter, env: currentEnv });
  return kernel;
}

/**
 * A task for a highlighted passage. It stays on the device (`device-only`) unless the learner chose the cloud for this
 * request, because a page can hold things the learner never meant to send anywhere.
 */
export function withPrivacy(task: Task, cloud: boolean): Task {
  return cloud ? { ...task, privacy: "any", needs: [...(task.needs ?? []), "learner-chose-cloud"] } : { ...task, privacy: "device-only" };
}

/** Start or resume the on-device model download through the SDK. Call it from a click: Chrome requires a user gesture. */
export async function prepareDevice(onProgress: (fraction: number) => void): Promise<void> {
  getKernel();
  if (!adapter) throw new Error("The extension has no Firebase configuration built in.");
  await adapter.prepareDevice(onProgress);
  await refreshDevice();
}
