import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation } from "react-router";
import { AuthError, useAuth } from "@/auth/AuthProvider";
import { EmailForm } from "@/auth/parts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { TriangleAlert } from "lucide-react";
import { useTitle } from "@/lib/useTitle";
import { homePath } from "@/shell/nav";
import { ProductMark } from "@/shell/ProductMark";
import { useCurrentWorkspace } from "@/workspace/useWorkspace";

type View = "finishing" | "confirm" | "expired" | "failed" | "done";

/**
 * `/sign-in/finish`: where the emailed link lands. Same device: finishes at once. Another device: asks for the
 * address again. An expired or used link says so and offers a new one.
 */
export function SignInFinish() {
  useTitle("Signing you in");
  const auth = useAuth();
  const location = useLocation();
  const { workspace } = useCurrentWorkspace();
  const keep = new URLSearchParams(location.search).get("keep") === "1";
  const [view, setView] = useState<View>("finishing");
  const started = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  async function finish(address: string) {
    try {
      await auth.completeEmailLink(window.location.href, address, { linkGuest: keep });
      setView("done");
    } catch (error) {
      setView(error instanceof AuthError && error.failure === "expired" ? "expired" : "failed");
    }
  }

  useEffect(() => {
    if (started.current || auth.status === "loading") return;
    started.current = true;
    if (!auth.isEmailLink(window.location.href)) {
      setView("expired");
      return;
    }
    const stored = auth.storedEmail();
    if (stored) void finish(stored);
    else setView("confirm");
    // Runs once per landing: the link is single use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.status]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [view]);

  if (view === "done" && auth.status === "signed-in" && workspace) return <Navigate to={homePath(workspace)} replace />;

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-8">
      <div className="w-full max-w-[400px] space-y-6">
        <ProductMark label="Learning OS" className="mx-auto size-10" />
        <Card className="py-0">
          <CardContent className="space-y-4 p-5 min-[600px]:p-7">
            {(view === "finishing" || view === "done") && (
              <p role="status" className="flex items-center gap-3 text-body">
                <Spinner aria-hidden />
                <span ref={headingRef as never} tabIndex={-1} className="outline-none">
                  Signing you in…
                </span>
              </p>
            )}
            {view === "confirm" && (
              <>
                <h1 ref={headingRef} tabIndex={-1} className="font-display text-title-m font-semibold outline-none">
                  Confirm your email
                </h1>
                <EmailForm onSubmit={finish} submitLabel="Finish signing in" busyLabel="Signing you in…" />
              </>
            )}
            {view === "expired" && (
              <>
                <Alert variant="warning" role="alert">
                  <TriangleAlert />
                  <AlertTitle ref={headingRef as never} tabIndex={-1} className="font-semibold outline-none">
                    That sign-in link has expired or was already used
                  </AlertTitle>
                  <AlertDescription>Send yourself a new one.</AlertDescription>
                </Alert>
                <Button asChild size="lg" className="h-10 w-full pointer-coarse:h-11">
                  <a href="/sign-in">Send a new link</a>
                </Button>
              </>
            )}
            {view === "failed" && (
              <>
                <p ref={headingRef as never} tabIndex={-1} role="alert" className="text-body text-destructive outline-none">
                  That didn't work. Try again.
                </p>
                <Button asChild size="lg" className="h-10 w-full pointer-coarse:h-11">
                  <a href="/sign-in">Send a new link</a>
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
