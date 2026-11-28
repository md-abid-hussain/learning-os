import { Check, Globe } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import { useTitle } from "@/lib/useTitle";
import { BRIDGE_MESSAGES, BridgeError } from "./lib/bridge";
import { pullCapture } from "./lib/importCapture";

type State = { phase: "pulling" } | { phase: "done"; title: string; site: string | null; existed: boolean } | { phase: "failed"; message: string };

const siteOf = (url?: string) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
};

/**
 * Where the extension's "Continue in the app" lands: `/capture/<id>`. The page text is pulled from the extension (nothing
 * travels in the address but the id), stored as a Source on this device, and the learner goes on in the Library.
 */
export function Component() {
  useTitle("Captured page");
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState<State>({ phase: "pulling" });
  const started = useRef<string | null>(null);

  useEffect(() => {
    if (started.current === id) return;
    started.current = id;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void pullCapture(id)
      .then(({ source, existed }) => {
        setState({ phase: "done", title: source.title, site: siteOf(source.url), existed });
        timer = setTimeout(() => navigate("/library", { replace: true }), 1_200);
      })
      .catch((error: unknown) => setState({ phase: "failed", message: error instanceof BridgeError ? BRIDGE_MESSAGES[error.reason] : "The page could not be added." }));
    return () => clearTimeout(timer);
  }, [id, navigate]);

  return (
    <div className="mx-auto flex max-w-[560px] flex-col gap-4 pt-10" aria-live="polite">
      <span className="grid size-10 place-items-center rounded-[10px] bg-surface-2 text-ink-2">{state.phase === "done" ? <Check aria-hidden="true" className="size-5" /> : <Globe aria-hidden="true" className="size-5" />}</span>
      {state.phase === "pulling" && <h1 className="text-h1">Getting your page from the extension</h1>}
      {state.phase === "done" && (
        <>
          <div className="flex flex-col gap-1">
            <h1 className="text-h1">{state.existed ? "Already in your Library" : "Added to your Library"}</h1>
            <p className="text-body text-ink-2">It is read on this device. Opening the Library so you can ask about it.</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[12px] border border-line px-4 py-2.5">
            <span className="flex min-w-0 flex-[1_1_240px] items-center gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-surface-2 text-ink-2">
                <Globe aria-hidden="true" className="size-3.5" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-body font-medium">{state.title}</span>
                {state.site && <span className="truncate text-caption text-ink-2">{state.site}</span>}
              </span>
            </span>
            <span className="ml-auto inline-flex items-center gap-1.5 whitespace-nowrap text-caption text-ink-2">
              <span aria-hidden="true" className="size-[7px] rounded-full bg-device" />
              Reading on this device
            </span>
          </div>
        </>
      )}
      {state.phase === "failed" && (
        <>
          <div className="flex flex-col gap-1">
            <h1 className="text-h1">That page did not come across</h1>
            <p role="alert" className="text-body text-ink-2">
              {state.message}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => window.location.reload()}>Try again</Button>
            <Button asChild variant="outline">
              <Link to="/library">Go to Library</Link>
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
