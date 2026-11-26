import type { DeviceStatus } from "@/kernel/runtime";

export type DeviceVerdict = {
  tone: "device" | "offline" | "cloud" | "wait";
  headline: string;
  detail: string;
  /** Setup steps, only when the device could run the model after a change. */
  steps: readonly string[] | null;
};

/** The first Chrome with Gemma 4 on the device. The welcome check and the Lab both use it. */
export const MIN_CHROME = 158;

export const CHROME_FLAGS: readonly string[] = [
  "gemma4-for-built-in-ai: Enabled",
  "prompt-api-multimodal-input: Enabled",
  "prompt-api-sampling-mode: Enabled",
  "decisions-api: Default",
];

const SETUP_STEPS: readonly string[] = [
  `Use desktop Chrome ${MIN_CHROME} or later.`,
  "Open chrome://flags and set the flags listed below.",
  "Restart Chrome and open this page again.",
  "Open Lab, Device in the app and choose Set up offline tutoring. It needs 20 GB of free disk to install the model.",
];

/** What this browser can do about Gemma 4 on the device, in words a visitor can act on. Pure: the facts come in as arguments. */
export function deviceVerdict(input: { status: DeviceStatus; isPhone: boolean; chromeMajor: number | null; hasApi: boolean }): DeviceVerdict {
  const { status, isPhone, chromeMajor, hasApi } = input;
  if (isPhone) return { tone: "cloud", headline: "This phone uses the cloud", detail: "The on-device model runs in Chrome on a laptop or desktop. Everything still works here through the cloud.", steps: null };
  if (status === "checking") return { tone: "wait", headline: "Checking this browser…", detail: "Looking for Chrome's built-in model.", steps: null };
  if (status === "ready") return { tone: "device", headline: "Gemma 4 is ready on this device", detail: "The tutor can answer here, with no connection.", steps: null };
  if (status === "downloading") return { tone: "wait", headline: "Gemma 4 is downloading", detail: "Open Lab, Device to follow the download.", steps: null };
  if (status === "downloadable") return { tone: "device", headline: "This browser can run Gemma 4", detail: "The model is not on this device yet. Continue, then open Lab, Device and choose Set up offline tutoring (20 GB of free disk is needed to install it).", steps: null };
  if (chromeMajor === null) return { tone: "offline", headline: "Gemma 4 needs Chrome", detail: `This is not Chrome. The app works here through the cloud; for the on-device half, open it in desktop Chrome ${MIN_CHROME} or later.`, steps: SETUP_STEPS };
  if (chromeMajor < MIN_CHROME) return { tone: "offline", headline: `Chrome ${chromeMajor} is too old for Gemma 4`, detail: `Update to Chrome ${MIN_CHROME} or later. Until then the app works through the cloud.`, steps: SETUP_STEPS };
  return {
    tone: "offline",
    headline: "Gemma 4 is not switched on in this Chrome",
    detail: hasApi ? "Chrome has the model API, but the model is not available yet. Check the flags below, restart Chrome, and try again." : "The on-device flags are off. The app works through the cloud until they are set.",
    steps: SETUP_STEPS,
  };
}

export const chromeMajorOf = (ua: string): number | null => {
  const m = /Chrome\/(\d+)/.exec(ua);
  return m && !/Edg\/|OPR\//.test(ua) ? Number(m[1]) : null;
};
