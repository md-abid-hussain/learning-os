import { storage } from "@/kernel/storage";

const KEY = "learningOs.autoCloudCheck.v1";

/**
 * "Let the cloud double-check grades the device is unsure of." Off unless the person turns it on: by default the screen only
 * offers the cloud check, and nothing leaves the device until it is pressed. It never applies offline.
 */
export const autoCloudCheck = {
  get: (): boolean => storage.get(KEY) === "on",
  set: (on: boolean) => (on ? storage.set(KEY, "on") : storage.remove(KEY)),
};
