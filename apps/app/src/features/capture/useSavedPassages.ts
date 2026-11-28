import { useEffect } from "react";
import { toast } from "sonner";
import { pullSavedOnce } from "./lib/importSaved";

/** On mount, bring passages saved in the Chrome extension into Notes and say how many arrived. Says nothing when none did. */
export function usePullSavedPassages(): void {
  useEffect(() => {
    let live = true;
    void pullSavedOnce().then((added) => {
      if (live && added > 0) toast(added === 1 ? "A passage you saved in the extension is in Notes." : `${added} passages you saved in the extension are in Notes.`);
    }).catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
}
