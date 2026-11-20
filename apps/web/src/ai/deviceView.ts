import { isPhoneDevice } from "../lib/platform";
import type { RuntimeState } from "./runtime";

/** What the ModelStatus card and chip show. Both come from this one function so they always agree. */
export type DeviceView =
  | "checking"
  | "not-set-up"
  | "downloading"
  | "paused"
  | "ready"
  | "cloud-only"
  | "no-space"
  | "stopped";

export function deviceView(runtime: Pick<RuntimeState, "device" | "deviceError" | "online">): DeviceView {
  if (isPhoneDevice) return "cloud-only";
  if (runtime.deviceError === "space") return "no-space";
  if (runtime.deviceError === "stopped") return "stopped";
  switch (runtime.device) {
    case "checking":
      return "checking";
    case "unsupported":
      return "cloud-only";
    case "downloadable":
      return "not-set-up";
    case "downloading":
      return runtime.online ? "downloading" : "paused";
    case "ready":
      return "ready";
  }
}
