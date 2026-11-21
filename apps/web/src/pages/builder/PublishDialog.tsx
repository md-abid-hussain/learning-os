import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { ChevronRight } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useRuntime } from "@/ai/runtime";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { announce } from "@/lib/live";
import { messageFor, publishToWorkspace } from "@/packs/cloud";
import { itemPath } from "@/builder/paths";
import { getServices } from "@/firebase";
import { assignPack } from "@/workspace/assignments";
import { listBatches, type BatchRow } from "@/workspace/groups";
import { useDraft } from "@/builder/useDraft";
import { useWorkspace } from "@/shell/WorkspaceContext";

/** Publish (S2.6): refuses while checks are open, otherwise says who gets the version and publishes it through the pack store. */
export function PublishDialog({ open, onClose, onPublished }: { open: boolean; onClose(): void; onPublished(version: number): void }) {
  const draft = useDraft();
  const { workspace } = useWorkspace();
  const { user } = useAuth();
  const runtime = useRuntime();
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [who, setWho] = useState<"everyone" | "batches">("everyone");
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const blocked = draft.checks.length > 0;
  // The batches to choose from (staff can read them all).
  useEffect(() => {
    const services = getServices();
    if (!open || !services || workspace.type === "personal") return;
    let alive = true;
    listBatches(services.db, workspace.id).then((list) => alive && setBatches(list), () => undefined);
    return () => {
      alive = false;
    };
  }, [open, workspace.id, workspace.type]);
  const personal = workspace.type === "personal";
  const { pack } = draft;

  async function publish() {
    if (!user) return;
    setPublishing(true);
    setError(null);
    try {
      const toBatches = who === "batches" ? chosen : undefined;
      const result = await publishToWorkspace(user.uid, workspace.id, pack.id, draft.version, toBatches);
      if (toBatches) {
        // Learners find a batch pack through its assignment, so the publish is not finished until it is assigned.
        const services = getServices();
        try {
          if (!services) throw new Error("offline");
          await assignPack(services.db, { uid: user.uid }, workspace.id, { packId: pack.id, version: result.version, batchIds: toBatches });
        } catch {
          toast("Published, but it wasn't assigned. Assign it from Assignments.");
        }
      }
      toast(`Version ${result.version} published`);
      announce(`Version ${result.version} published.`);
      onPublished(result.version);
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setPublishing(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !publishing && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        {blocked ? (
          <>
            <DialogHeader>
              <DialogTitle>
                Fix {draft.checks.length} {draft.checks.length === 1 ? "thing" : "things"} before publishing
              </DialogTitle>
              <DialogDescription>Each one links to the item at fault.</DialogDescription>
            </DialogHeader>
            <ul className="divide-y rounded-lg border">
              {draft.checks.map((check) => (
                <li key={check.id}>
                  <Link to={itemPath(workspace.id, pack.id, check.to)} onClick={onClose} className="flex items-center justify-between gap-2 p-3 text-body outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">
                    <span className="break-words">{check.title}</span>
                    <ChevronRight aria-hidden className="size-4 shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button onClick={onClose}>Close</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Publish version {draft.version}?</DialogTitle>
              <DialogDescription>
                {pack.title} · {pack.concepts.length} concepts · {pack.questions.length} questions · {pack.diagrams.length} diagrams
              </DialogDescription>
            </DialogHeader>
            {!personal && (
              <fieldset className="space-y-2">
                <legend className="mb-1 text-body font-medium">Who gets it</legend>
                <label className="flex items-start gap-3 rounded-lg border p-3 pointer-coarse:min-h-11">
                  <input type="radio" name="who" checked={who === "everyone"} onChange={() => setWho("everyone")} className="mt-1 size-4" />
                  <span>
                    <span className="block text-body font-medium">Everyone in {workspace.name}</span>
                    <span className="block text-caption text-muted-foreground">Learners get it on their devices and can study offline</span>
                  </span>
                </label>
                <label className="flex items-start gap-3 rounded-lg border p-3 pointer-coarse:min-h-11">
                  <input type="radio" name="who" checked={who === "batches"} disabled={batches.length === 0} onChange={() => setWho("batches")} aria-describedby="who-batches" className="mt-1 size-4" />
                  <span>
                    <span className="block text-body font-medium">Batches I choose</span>
                    <span id="who-batches" className="block text-caption text-muted-foreground">{batches.length === 0 ? "Create a batch first, on the Batches screen." : "Only learners in those batches get it"}</span>
                  </span>
                </label>
                {who === "batches" && (
                  <div className="space-y-2 rounded-lg border p-3">
                    {batches.map((b) => (
                      <label key={b.id} className="flex items-center gap-3 pointer-coarse:min-h-11">
                        <input type="checkbox" checked={chosen.includes(b.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, b.id] : c.filter((x) => x !== b.id)))} className="size-4" />
                        <span className="text-body">{b.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            )}
            <Field>
              <FieldLabel htmlFor="publish-note">What's in this version (optional)</FieldLabel>
              <Input id="publish-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example, Added word problems" />
            </Field>
            <p className="text-body text-muted-foreground">
              {personal ? "Version " + draft.version + " is saved to your account." : `Learners get version ${draft.version} the next time they sync.`} Published versions can't be edited; to change something later, publish version {draft.version + 1}. Progress carries over between versions.
            </p>
            {!runtime.online && <p className="text-body text-muted-foreground">Publishing needs the internet.</p>}
            {error && (
              <Alert variant="destructive" role="alert">
                <AlertTitle>That didn't work. Try again.</AlertTitle>
                <AlertDescription className="text-foreground">{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button variant="ghost" onClick={onClose} disabled={publishing}>
                Cancel
              </Button>
              <Button onClick={() => void publish()} disabled={publishing || !runtime.online || draft.readOnly || (who === "batches" && chosen.length === 0)} aria-busy={publishing}>
                {publishing && <Spinner aria-hidden />}
                {publishing ? "Publishing…" : personal ? "Publish for me" : who === "batches" ? `Publish to ${chosen.length} ${chosen.length === 1 ? "batch" : "batches"}` : `Publish to ${workspace.name}`}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
