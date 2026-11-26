import type { TaskWait } from "@learning-os/kernel";

/** True when the Kernel says the cloud did not answer and the device is answering instead (see ADR-003, "cloud-failed"). */
export const isFallback = (wait: TaskWait | undefined): boolean => wait?.reason === "fallback";

/** The line a screen shows while the device answers after the cloud failed: `doing` is what it is doing ("Thinking", "Marking"). */
export const cloudDidNotAnswer = (doing: string): string => `The cloud didn't answer. ${doing} on this device…`;
