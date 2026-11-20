import { Link } from "react-router";
import { Plus, UserRound } from "lucide-react";
import { ModelStatus } from "@/components/ai/ModelStatus";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/auth/AuthProvider";
import { useOverlay } from "@/lib/useOverlay";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { Page, PageHead } from "./Page";

const SAMPLES = [
  { id: "sample-math-8", code: "Sample · Math 8", title: "Linear equations", meta: "School algebra · 12 concepts" },
  { id: "sample-physiology", code: "Sample · Physiology", title: "Cardiac output and its regulation", meta: "Medical physiology · 9 concepts" },
] as const;

const card = "flex h-full flex-col gap-2 rounded-lg border bg-card p-4 text-card-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background pointer-coarse:min-h-11";

/**
 * Guest start: a first thing to study (a sample pack) or a way to add your own material, and a plain note that
 * a guest's work lives on this device until they create an account. Each card is one link, one Tab stop.
 */
export function Welcome() {
  useTitle("Welcome");
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const account = useOverlay("account", "create");

  return (
    <Page>
      {user?.isAnonymous && (
        <Alert variant="info" role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 has-[>svg]:grid-cols-none">
          <UserRound aria-hidden className="size-4 text-info" />
          <div className="min-w-0 flex-1">
            <AlertTitle className="line-clamp-none font-semibold">You're trying this as a guest</AlertTitle>
            <AlertDescription className="text-foreground">
              Your work is saved on this device. Create an account to keep it and use it on other devices.
            </AlertDescription>
          </div>
          <Button size="sm" onClick={() => account.setOpen(true)} className="pointer-coarse:h-11">
            Create account
          </Button>
        </Alert>
      )}

      <PageHead title="What would you like to study first?" sub="Start with a sample pack to see how it works, or add your own material." />

      <ul className="grid grid-cols-1 gap-4 @min-[560px]/stage:grid-cols-2 @min-[880px]/stage:grid-cols-3">
        {SAMPLES.map((sample) => (
          <li key={sample.id}>
            <Link to={`/w/${workspace.id}/packs/${sample.id}`} aria-label={`${sample.title}, ${sample.meta.replace(" · ", ", ")}`} className={card}>
              <span aria-hidden className="font-mono text-caption text-muted-foreground">
                {sample.code}
              </span>
              <span aria-hidden className="font-display text-title-s font-semibold">
                {sample.title}
              </span>
              <span aria-hidden className="text-body text-muted-foreground">
                {sample.meta}
              </span>
              <span aria-hidden className="mt-auto pt-2 text-body font-medium text-primary underline underline-offset-4">
                Open sample
              </span>
            </Link>
          </li>
        ))}
        <li>
          <Link to={`/w/${workspace.id}/builder/new`} className={cn(card, "border-dashed")}>
            <span className="flex items-center gap-2 font-display text-title-s font-semibold">
              <Plus aria-hidden className="size-5" />
              Add your own notes
            </span>
            <span className="text-body text-muted-foreground">
              A PDF, slides, photos of notes or pasted text. The cloud builds a pack once; guests have a smaller cloud allowance.
            </span>
            <span aria-hidden className="mt-auto pt-2 text-body font-medium text-primary underline underline-offset-4">
              Add sources
            </span>
          </Link>
        </li>
      </ul>

      <ModelStatus />
    </Page>
  );
}
