/*
 * Which classes a unit pack belongs to, per person on this device. A learner's study data is keyed by the pack id alone, so the
 * sync needs to know where a pack's progress summary goes: every class workspace that holds that pack (a unit can be assigned
 * by more than one class). Recorded when the unit is downloaded (or found already on the device) for an assignment or test.
 * A pack built here and never assigned has no entry, so no summary is attempted for it.
 */

const key = (uid: string, packId: string) => `los.classpack.${uid}.${packId}`;
const bare = (packKey: string) => packKey.slice(packKey.indexOf("~") + 1);

/** Every class recorded for the pack, oldest first. Older entries stored one bare class id; both forms are read. */
export function classesOfPack(uid: string, packKey: string): string[] {
  try {
    const raw = localStorage.getItem(key(uid, bare(packKey)));
    if (!raw) return [];
    if (raw.startsWith("[")) return (JSON.parse(raw) as unknown[]).filter((x): x is string => typeof x === "string");
    return [raw];
  } catch {
    return [];
  }
}

export function rememberClassPack(uid: string, packId: string, classId: string): void {
  try {
    const have = classesOfPack(uid, packId);
    if (!have.includes(classId)) localStorage.setItem(key(uid, packId), JSON.stringify([...have, classId]));
  } catch {
    // Without storage the summary is not sent; study itself is unaffected.
  }
}

/** The class a pack was most recently assigned by, or null. */
export function classOfPack(uid: string, packKey: string): string | null {
  return classesOfPack(uid, packKey).at(-1) ?? null;
}

/**
 * Stop reporting to a class: it is taken out of every pack's list for this person. Used when the class keeps refusing the
 * summary (the person was removed from it), so the same refusal is not met every round. A unit assigned again by the class
 * (after the person rejoins) is recorded again when it is downloaded.
 */
export function forgetClass(uid: string, classId: string): void {
  try {
    const prefix = `los.classpack.${uid}.`;
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const rest = classesOfPack(uid, k.slice(prefix.length)).filter((c) => c !== classId);
      if (rest.length === 0) localStorage.removeItem(k);
      else localStorage.setItem(k, JSON.stringify(rest));
    }
  } catch {
    // Without storage nothing was remembered either.
  }
}
