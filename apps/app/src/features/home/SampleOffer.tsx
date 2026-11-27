import { Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { addSampleCourse, sampleCourses } from "@/data/seed";

/**
 * "Try a sample course": the bundled, ready-built sample courses, added only when the learner asks. Opens the course it adds.
 * Used by Home's empty state (and free for Study's).
 */
export function SampleOffer({ className }: { className?: string }) {
  const navigate = useNavigate();
  const samples = useMemo(() => sampleCourses(), []);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  if (samples.length === 0) return null;

  async function add(id: string) {
    setAdding(id);
    try {
      const added = await addSampleCourse(id);
      if (added) navigate(`/course/${added}`);
    } catch {
      toast.error("That sample did not load. Try again.");
    } finally {
      setAdding(null);
    }
  }

  if (!open) {
    return (
      <Button variant="outline" className={className} onClick={() => setOpen(true)} aria-expanded={false}>
        <Sparkles aria-hidden="true" className="size-4" /> Try a sample course
      </Button>
    );
  }
  return (
    <div role="group" aria-label="Sample courses" className={"flex flex-wrap gap-2 " + (className ?? "")}>
      {samples.map((s) => (
        <Button key={s.id} size="sm" variant="outline" disabled={adding !== null} onClick={() => void add(s.id)}>
          {adding === s.id ? "Adding…" : s.title}
        </Button>
      ))}
    </div>
  );
}
