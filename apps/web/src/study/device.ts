import { storage } from "@/lib/storage";

const KEY = "learning-os:device-id";

/**
 * A stable id for this browser, stamped on every study event so that events from several devices merge in one order.
 * If storage is blocked the id lasts only for this page load; events written then still merge correctly.
 */
let cached: string | null = null;
export function getDeviceId(): string {
  if (cached) return cached;
  let id = storage.get(KEY);
  if (!id) {
    id = `web-${crypto.randomUUID()}`;
    storage.set(KEY, id);
  }
  cached = id;
  return id;
}
