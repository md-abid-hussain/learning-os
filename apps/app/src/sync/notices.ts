import { notify } from "@/kernel/live";
import type { RecordRef, RecordSyncResult } from "./recordSync";

/**
 * What a records round should tell the person, once: a change from another device that their edit here replaced (last write
 * wins), an edit kept back because the server has a version only a newer app can read, and work too large to sync. Plain
 * words, no record ids. Too-large work is said once per record per page load, so a round every few minutes does not repeat it.
 */
const WHAT: Record<RecordRef["kind"], string> = { course: "a course", pack: "a unit", source: "a source", chunk: "a source", thread: "a tutor chat", message: "a tutor message", note: "a note" };

export function noticesFor(result: Pick<RecordSyncResult, "replaced" | "held" | "tooLarge"> & Partial<Pick<RecordSyncResult, "heldReplaced">>, alreadyTold: Set<string>): string[] {
  const out: string[] = [];
  if (result.replaced.length > 0) {
    const n = result.replaced.length;
    out.push(n === 1 ? `Your edit to ${WHAT[result.replaced[0]!.kind]} here replaced a change made on another device.` : `Your edits here replaced ${n} changes made on another device.`);
  }
  // Said once per page load: the held edits stay held every round until the app is updated.
  if (result.held > 0 && !alreadyTold.has("held")) {
    alreadyTold.add("held");
    out.push("Some edits were kept on this device: a newer version of Learning OS changed them elsewhere. Update the app to sync them.");
  }
  const dropped = result.heldReplaced ?? [];
  if (dropped.length > 0) {
    out.push(dropped.length === 1 ? `Your edit to ${WHAT[dropped[0]!.kind]} was not sent: the newer version from another device replaced it here after the update.` : `${dropped.length} of your edits were not sent: the newer versions from another device replaced them here after the update.`);
  }
  const fresh = result.tooLarge.filter((r) => !alreadyTold.has(`${r.kind}~${r.ref}`));
  if (fresh.length > 0) {
    for (const r of fresh) alreadyTold.add(`${r.kind}~${r.ref}`);
    out.push(fresh.length === 1 ? `${WHAT[fresh[0]!.kind][0]!.toUpperCase()}${WHAT[fresh[0]!.kind].slice(1)} is too large to sync. It stays on this device only.` : `${fresh.length} items are too large to sync. They stay on this device only.`);
  }
  return out;
}

/** A session document this version cannot read was set aside: the rest of the history keeps downloading. Said once per page load. */
let unreadableTold = false;
export function announceUnreadableSession(): void {
  if (unreadableTold) return;
  unreadableTold = true;
  notify("Some study history from another device could not be read by this version of Learning OS. It is kept, and tried again after a day. Updating the app may fix it.");
}

const told = new Set<string>();

/** Show what a round should say, as toasts. */
export function announceRecordRound(result: Pick<RecordSyncResult, "replaced" | "held" | "tooLarge"> & Partial<Pick<RecordSyncResult, "heldReplaced">>): void {
  for (const message of noticesFor(result, told)) notify(message);
}
