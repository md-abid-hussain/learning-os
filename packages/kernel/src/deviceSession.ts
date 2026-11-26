/**
 * The device model can fail to start a session ("The device is unable to create a session to run the model", an
 * InvalidStateError from Chrome's Prompt API) when it is busy with another tab or window, or has just been evicted from memory. It
 * usually works a moment later, so the Kernel tries once more; if it still fails the person gets one plain sentence instead of the
 * browser's own text.
 */

/** How long to wait before the one retry. */
export const DEVICE_SESSION_RETRY_MS = 1500;

export const DEVICE_SESSION_MESSAGE = "The model on this device could not start. Try again in a moment.";

export function isDeviceSessionError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  return /unable to create a session/i.test(typeof message === "string" ? message : "") || (name === "InvalidStateError" && /session|model/i.test(typeof message === "string" ? message : ""));
}

/** Thrown when the device could not start a session twice in a row. `message` is safe to show. */
export class DeviceSessionError extends Error {
  constructor(options?: { cause?: unknown }) {
    super(DEVICE_SESSION_MESSAGE, options);
    this.name = "DeviceSessionError";
  }
}
