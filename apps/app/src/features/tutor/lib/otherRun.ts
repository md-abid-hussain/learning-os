import type { DeviceStatus } from "@/kernel/runtime";

export type Side = "device" | "cloud";

const where = (side: Side) => (side === "device" ? "on this device" : "in the cloud");

/** The button under an answer that runs the same question on the other side ("Run on this device"). */
export const runOtherLabel = (answered: Side) => `Run ${where(answered === "device" ? "cloud" : "device")}`;

/**
 * Whether to offer that button at all (MD-511): only when the other side can run it now. Without a ready model the Kernel
 * would fall back to the cloud, so "Run on this device" would only ask the cloud again.
 */
export function canRunOther(answered: Side, device: DeviceStatus, online: boolean): boolean {
  return answered === "device" ? online : device === "ready";
}

/**
 * The second answer's heading names where it actually ran, never only where it was asked to run; when the Kernel fell back to
 * the other side, one plain line says so.
 */
export function otherRunText(asked: Side, ran?: Side): { heading: string; note: string | null } {
  const side = ran ?? asked;
  const note = ran && ran !== asked ? (asked === "device" ? "This device had no model ready, so the cloud answered instead." : "The cloud did not answer, so this device did.") : null;
  return { heading: `The same question, ${where(side)}`, note };
}
