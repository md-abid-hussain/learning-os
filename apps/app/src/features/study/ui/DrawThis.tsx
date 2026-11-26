import { runStructured } from "@learning-os/kernel";
import { parseVisualEnvelope, VisualEnvelopeSchema, type VisualBlock, type VisualEnvelope } from "@learning-os/schema";
import { useEffect, useState } from "react";
import { BookmarkPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trackedKernel } from "@/kernel/runtime";
import { VISUAL_KINDS, visualTask, type VisualKind } from "@/features/tutor/lib/turn";
import { VisualBlocks } from "@/visuals/VisualBlocks";

const PRIMARY: VisualKind[] = ["diagram", "plot", "sim"];
const MORE: VisualKind[] = ["geometry", "code", "mermaid", "table", "steps", "chart"];

/**
 * One-tap "draw this" under a concept's explanation: the same schema-constrained Kernel call as the tutor, one block of
 * one kind, validated before it is drawn. The drawings belong to this visit; they are not saved to the pack. With `onSave`,
 * the latest drawing can be kept in the learner's notes.
 */
export function DrawThis({ text, topic, resetKey, onSave }: { text: string; topic: string; resetKey: string; onSave?: (visual: VisualEnvelope) => void }) {
  const [blocks, setBlocks] = useState<VisualBlock[]>([]);
  const [making, setMaking] = useState<VisualKind | null>(null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);

  useEffect(() => {
    setBlocks([]);
    setFailed(false);
  }, [resetKey]);

  const draw = async (kind: VisualKind) => {
    const kernel = trackedKernel();
    if (!kernel) return setFailed(true);
    setMaking(kind);
    setFailed(false);
    try {
      const result = await runStructured(kernel, visualTask(kind, text, `Explain: ${topic}`), VisualEnvelopeSchema, { escalate: true });
      const parsed = result.status === "done" ? parseVisualEnvelope(result.value) : null;
      if (!parsed || parsed.envelope.blocks.length === 0) setFailed(true);
      else setBlocks((b) => [...b, ...parsed.envelope.blocks].slice(-6));
    } catch {
      setFailed(true);
    } finally {
      setMaking(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Draw this">
        {(more ? [...PRIMARY, ...MORE] : PRIMARY).map((k) => (
          <Button key={k} variant="outline" size="sm" disabled={making !== null} onClick={() => void draw(k)}>
            {making === k ? "Drawing…" : VISUAL_KINDS[k].label}
          </Button>
        ))}
        {!more && (
          <Button variant="ghost" size="sm" aria-expanded={false} onClick={() => setMore(true)}>
            More
          </Button>
        )}
      </div>
      {failed && <p className="text-small text-ink-2">That could not be drawn. The explanation still stands. Try again, or a different kind.</p>}
      {blocks.length > 0 && <VisualBlocks input={{ v: 1, blocks }} />}
      {blocks.length > 0 && onSave && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => onSave({ v: 1, blocks: blocks.slice(-1) })}>
          <BookmarkPlus aria-hidden="true" className="size-4" /> Save drawing
        </Button>
      )}
    </div>
  );
}
