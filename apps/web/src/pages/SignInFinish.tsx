import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation } from "react-router";
import { toast } from "sonner";
import { CloudOff, TriangleAlert } from "lucide-react";
import { AuthError, useAuth } from "@/auth/AuthProvider";
import { CheckYourEmail, EmailForm } from "@/auth/parts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { announce } from "@/lib/live";
import { useTitle } from "@/lib/useTitle";
import { homePath, pendingJoinLink } from "@/shell/nav";
import { ProductMark } from "@/shell/ProductMark";
import { useCurrentWorkspace } from "@/workspace/useWorkspace";

type View = "finishing" | "confirm" | "expired" | "failed" | "offline" | "exists" | "ask" | "sent" | "done";

const WRONG_ADDRESS = "That isn't the address we sent the link to.";

/**
 * `/sign-in/finish`: where the emailed link lands. Same device: finishes at once. Another device: asks for the
 * address again, and a wrong address keeps the form (the link is still good). An expired or used link says so and
 * sends a new one to the stored address, or asks for it when none is stored.
 */
export function SignInFinish() {
  useTitle("Signing you in");
  const auth = useAuth();
  const location = useLocation();
  const { workspace } = useCurrentWorkspace();
  const keep = new URLSearchParams(location.search).get("keep") === "1";
  const [view, setView] = useState<View>("finishing");
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  /** The address of a sign-in that did not finish because the connection was down. */
  const [pending, setPending] = useState<string | null>(null);
  const started = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const confirmInput = useRef<HTMLInputElement>(null);

  async function finish(typed: string) {
    setConfirmError(null);
    setPending(typed);
    setView("finishing");
    try {
      await auth.completeEmailLink(window.location.href, typed, { linkGuest: keep });
      if (keep) toast("Your work is saved to your account");
      setView("done");
    } catch (error) {
      const failure = error instanceof AuthError ? error.failure : "other";
      if (failure === "wrong-address") {
        // The link is still valid: stay on the form and say what is wrong.
        setConfirmError(WRONG_ADDRESS);
        setView("confirm");
        requestAnimationFrame(() => confirmInput.current?.focus());
      } else if (failure === "offline") {
        // The link is still unused: finish by itself when the connection comes back.
        setView("offline");
      } else if (failure === "exists") {
        setAddress(typed);
        setView("exists");
      } else {
        setView(failure === "expired" ? "expired" : "failed");
      }
    }
  }

  /** Send a sign-in link: to the given address, else the stored one, else ask for it. */
  async function sendLink(to?: string, options?: { keepGuestWork?: boolean; resend?: boolean }) {
    setPending(null);
    const target = to ?? auth.storedEmail();
    if (!target) {
      setView("ask");
      return;
    }
    try {
      await auth.sendEmailLink(target, { keepGuestWork: options?.keepGuestWork ?? keep });
      setAddress(target);
      setView("sent");
      if (options?.resend) toast("Link sent again");
      else announce("Check your email");
    } catch (error) {
      setView(error instanceof AuthError && error.failure === "offline" ? "offline" : "failed");
    }
  }

  // Offline: finish by itself when the connection returns.
  useEffect(() => {
    if (view !== "offline") return;
    const retry = () => {
      if (pending !== null) void finish(pending);
      else void sendLink();
    };
    addEventListener("online", retry);
    return () => removeEventListener("online", retry);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, pending]);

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

  if (view === "done" && auth.status === "signed-in" && workspace) return <Navigate to={pendingJoinLink() ?? homePath(workspace)} replace />;

  const newLink = (
    <Button size="lg" className="h-10 w-full pointer-coarse:h-11" onClick={() => void sendLink()}>
      Send a new link
    </Button>
  );

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-8">
      <div className="w-full max-w-[400px] space-y-6">
        <ProductMark label="Learning OS" className="mx-auto size-10" />
        <Card className="py-0">
          <CardContent className="space-y-4 p-5 min-[600px]:p-7">
            {(view === "finishing" || view === "done") && (
              <p role="status" className="flex items-center gap-3 text-body">
                <Spinner aria-hidden />
                <span ref={headingRef} tabIndex={-1} className="outline-none">
                  Signing you in…
                </span>
              </p>
            )}
            {view === "confirm" && (
              <>
                <h1 ref={headingRef} tabIndex={-1} className="font-display text-title-m font-semibold outline-none">
                  Confirm your email
                </h1>
                <EmailForm onSubmit={finish} submitLabel="Finish signing in" busyLabel="Signing you in…" inputRef={confirmInput} externalError={confirmError} />
              </>
            )}
            {view === "expired" && (
              <>
                <Alert variant="warning" role="alert">
                  <TriangleAlert />
                  <AlertTitle ref={headingRef} tabIndex={-1} className="line-clamp-none font-semibold outline-none">
                    That sign-in link has expired or was already used
                  </AlertTitle>
                  <AlertDescription>Send yourself a new one.</AlertDescription>
                </Alert>
                {newLink}
              </>
            )}
            {view === "offline" && (
              <Alert variant="neutral" role="status">
                <CloudOff />
                <AlertTitle ref={headingRef} tabIndex={-1} className="line-clamp-none font-semibold outline-none">
                  You're offline
                </AlertTitle>
                <AlertDescription>We'll finish signing you in as soon as you're back online.</AlertDescription>
              </Alert>
            )}
            {view === "failed" && (
              <>
                <p ref={headingRef} tabIndex={-1} role="alert" className="text-body text-destructive outline-none">
                  That didn't work. Try again.
                </p>
                {newLink}
              </>
            )}
            {view === "exists" && (
              <>
                <div className="space-y-2">
                  <h1 ref={headingRef} tabIndex={-1} className="font-display text-title-m font-semibold outline-none">
                    You already have an account
                  </h1>
                  <p className="text-body text-muted-foreground">
                    <strong className="font-semibold text-foreground">{address}</strong> already has an account, so it can't be linked to this guest. Sign in to it with a link instead, and we'll copy your guest work into it.
                  </p>
                </div>
                <Button size="lg" className="h-10 w-full pointer-coarse:h-11" onClick={() => void sendLink(address, { keepGuestWork: false })}>
                  Email me a sign-in link
                </Button>
              </>
            )}
            {view === "ask" && (
              <>
                <h1 ref={headingRef} tabIndex={-1} className="font-display text-title-m font-semibold outline-none">
                  Send a new link
                </h1>
                <EmailForm autoFocus onSubmit={(typed) => sendLink(typed)} initialValue={address} />
              </>
            )}
            {view === "sent" && (
              <CheckYourEmail
                email={address}
                headingRef={headingRef}
                onResend={() => void sendLink(address, { resend: true })}
                onDifferent={() => setView("ask")}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
