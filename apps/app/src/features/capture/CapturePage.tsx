import { Check, Globe } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Reveal } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { useTitle } from "@/lib/useTitle";
import { BRIDGE_MESSAGES, BridgeError } from "./lib/bridge";
import { pullCapture } from "./lib/importCapture";

type State = { phase: "pulling" } | { phase: "done"; title: string; existed: boolean } | { phase: "failed"; message: string };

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
        setState({ phase: "done", title: source.title, existed });
        timer = setTimeout(() => navigate("/library", { replace: true }), 1_200);
      })
      .catch((error: unknown) => setState({ phase: "failed", message: error instanceof BridgeError ? BRIDGE_MESSAGES[error.reason] : "The page could not be added." }));
    return () => clearTimeout(timer);
  }, [id, navigate]);

  return (
    <Reveal className="mx-auto flex max-w-[560px] flex-col gap-5 pt-10" aria-live="polite">
      <div className="flex size-12 items-center justify-center rounded-full bg-surface-2 text-ink-2">{state.phase === "done" ? <Check aria-hidden="true" className="size-6" /> : <Globe aria-hidden="true" className="size-6" />}</div>
      {state.phase === "pulling" && <h1 className="font-serif text-h2">Getting your page from the extension…</h1>}
      {state.phase === "done" && (
        <>
          <h1 className="font-serif text-h2">{state.existed ? "Already in your Library" : "Added to your Library"}</h1>
          <p className="text-body text-ink-2">“{state.title}” is read on this device. Opening the Library so you can ask about it.</p>
        </>
      )}
      {state.phase === "failed" && (
        <>
          <h1 className="font-serif text-h2">That page did not come across</h1>
          <p role="alert" className="text-body text-ink-2">
            {state.message}
          </p>
          <div className="flex gap-2.5">
            <Button onClick={() => window.location.reload()}>Try again</Button>
            <Button asChild variant="outline">
              <Link to="/library">Go to Library</Link>
            </Button>
          </div>
        </>
      )}
    </Reveal>
  );
}
