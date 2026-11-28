import { Globe } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { inboxList, type CaptureMeta } from "./lib/bridge";
import { pullCapture } from "./lib/importCapture";
import { usePullSavedPassages } from "./useSavedPassages";

/**
 * "3 captures waiting": pages captured in the Chrome extension that are not in the Library yet. It also brings passages
 * saved in the extension into Notes (silently, with a toast when some arrive). It shows only where the
 * extension answers (the same Chrome, extension on); anywhere else it renders nothing and says nothing.
 */
export function CapturesWaiting() {
  const [waiting, setWaiting] = useState<CaptureMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const navigate = useNavigate();
  usePullSavedPassages();

  useEffect(() => {
    let live = true;
    void inboxList()
      .then((items) => live && setWaiting(items))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (waiting.length === 0) return null;

  const addAll = async () => {
    setBusy(true);
    setFailed(false);
    try {
      for (const item of waiting) await pullCapture(item.id);
      navigate("/library");
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-line bg-surface px-4 py-3" role="status">
      <Globe aria-hidden="true" className="size-5 text-ink-2" />
      <span className="text-body">
        {waiting.length} {waiting.length === 1 ? "capture" : "captures"} waiting
      </span>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void addAll()}>
        {busy ? "Adding…" : "Add to Library"}
      </Button>
      {failed && <span className="text-small text-ink-2">Some did not come across. Try again.</span>}
    </div>
  );
}
