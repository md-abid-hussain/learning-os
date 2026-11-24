import { ImagePlus } from "lucide-react";
import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { cn } from "@/lib/utils";
import { preparePhoto } from "./lib/image";
import { snapSession } from "./lib/instance";

/**
 * The omnibar's photo button: pick or take a picture of a question and Snap & Solve opens on it (product-spec 3.1, "an
 * image is detected as snap"). The picture is scaled in the browser and read through the Kernel; it is not kept.
 */
export function SnapButton({ className }: { className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const [problem, setProblem] = useState(false);

  async function pick(file: File | undefined) {
    if (!file) return;
    setProblem(false);
    try {
      const { photo, previewUrl } = await preparePhoto(file);
      navigate(`/snap/${await snapSession.startPhoto(photo, previewUrl)}`);
    } catch {
      setProblem(true);
    }
  }

  return (
    <>
      <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void pick(e.target.files?.[0])} />
      <button
        type="button"
        aria-label={problem ? "That file would not open. Add a photo of a question" : "Add a photo of a question"}
        title={problem ? "That file would not open" : "Photo of a question"}
        onClick={() => input.current?.click()}
        className={cn("inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink", problem && "border-danger text-danger", className)}
      >
        <ImagePlus aria-hidden="true" className="size-5" />
      </button>
    </>
  );
}
