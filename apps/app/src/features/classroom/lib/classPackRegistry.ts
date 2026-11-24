/*
 * Which class a unit pack belongs to, per person on this device. A learner's study data is keyed by the bare pack id, so the
 * sync needs to know where a pack's progress summary goes: the class workspace that holds that pack. Recorded when the unit
 * is downloaded (or found already on the device) for an assignment or test. A pack built here and never assigned has no entry,
 * so no summary is attempted for it.
 */

const key = (uid: string, packId: string) => `los.classpack.${uid}.${packId}`;

export function rememberClassPack(uid: string, packId: string, classId: string): void {
  try {
    localStorage.setItem(key(uid, packId), classId);
  } catch {
    // Without storage the summary is not sent; study itself is unaffected.
  }
}

/** The class workspace for a pack key (a bare pack id), or null. */
export function classOfPack(uid: string, packKey: string): string | null {
  try {
    return localStorage.getItem(key(uid, packKey));
  } catch {
    return null;
  }
}
