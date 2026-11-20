import { Card, CardContent } from "@/components/ui/card";
import { useTitle } from "@/lib/useTitle";
import { ProductMark } from "@/shell/ProductMark";

/** Shown until the developer has connected a Firebase project (or turned on the local emulators). */
export function Setup() {
  useTitle("Set up");
  return (
    <main className="grid min-h-dvh place-items-center bg-background p-4">
      <Card className="w-full max-w-xl py-0">
        <CardContent className="space-y-4 p-6">
          <ProductMark label="Learning OS" className="size-10" />
          <h1 className="font-display text-title-l font-semibold">Connect a Firebase project</h1>
          <p className="text-body text-muted-foreground">
            Learning OS needs its own Firebase project before anyone can sign in. This is a one-time step for the developer.
          </p>
          <ol className="list-decimal space-y-2 pl-5 text-body">
            <li>Create a project in the Firebase console and add a Web app.</li>
            <li>Enable Authentication (Google, Anonymous and Email link) and create a Firestore database.</li>
            <li>Open AI Logic, choose the Gemini Developer API, and finish the guided setup.</li>
            <li>
              Copy <code className="font-mono text-caption">apps/web/.env.example</code> to <code className="font-mono text-caption">apps/web/.env.local</code> and paste the web app's config values.
            </li>
            <li>
              Restart <code className="font-mono text-caption">pnpm dev</code>.
            </li>
          </ol>
          <p className="text-body text-muted-foreground">
            No project yet? Run <code className="font-mono text-caption">pnpm --filter @learning-os/web dev:emulators</code> to use the local Firebase emulators instead.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
