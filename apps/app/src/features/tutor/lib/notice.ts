import type { DeviceStatus } from "@/kernel/runtime";

/**
 * Whether the composer shows its offline notice ("Answering from the cloud needs a connection"). It is a warning before
 * a question is sent, so it steps aside once the thread already says why the tutor could not answer: one message, not two.
 */
export function showOfflineNotice(device: DeviceStatus, pendingPhase: string | undefined): boolean {
  return device !== "ready" && pendingPhase !== "failed";
}
