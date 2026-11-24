import { getKv, setKv } from "@/data/db";

/** kv key: the visitor has chosen on the welcome page (guest or sign in), so `/` goes straight to Home from then on. */
export const ENTERED_KEY = "los.entered";

let entered = false;

/** True once the visitor has chosen. Remembered in memory after the first read so route loaders stay cheap. */
export async function hasEntered(): Promise<boolean> {
  if (entered) return true;
  try {
    entered = await getKv<boolean>(ENTERED_KEY, false);
  } catch {
    entered = false;
  }
  return entered;
}

export async function markEntered(): Promise<void> {
  entered = true;
  try {
    await setKv(ENTERED_KEY, true);
  } catch {
    /* storage unavailable: the choice lasts until the page reloads */
  }
}

/** Test seam. */
export function resetEnteredCache(): void {
  entered = false;
}
