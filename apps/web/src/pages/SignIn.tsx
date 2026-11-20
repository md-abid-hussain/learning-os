import { useEffect, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { CircleAlert, CloudOff, RefreshCw } from "lucide-react";
import { AuthError, useAuth } from "@/auth/AuthProvider";
import { CheckYourEmail, EmailForm, GoogleMark } from "@/auth/parts";
import { checkConnection, useRuntime } from "@/ai/runtime";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { announce } from "@/lib/live";
import { useTitle } from "@/lib/useTitle";
import { Opening } from "@/routes/guards";
import { homePath, pendingJoinLink, returnPath } from "@/shell/nav";
import { ProductMark } from "@/shell/ProductMark";
import { useCurrentWorkspace } from "@/workspace/useWorkspace";
import { toast } from "sonner";

type View = "default" | "sent" | "google-failed" | "email-failed";

const PITCH: { lead: string; text: string }[] = [
  { lead: "Packs from your material.", text: "Your teacher's notes, a PDF or a lecture become explanations, questions and hints." },
  {
    lead: "Tutoring on capable devices.",
    text: "Hints, explanations and grading run on the device, so they keep working offline. Other devices use the cloud automatically.",
  },
  { lead: "Progress that follows you.", text: "Saved on this device first, then synced to your account." },
];

/**
 * Sign in: Google, an email link, or a guest. Two columns on a wide window (the pitch, then the card), one
 * column on a phone. There is no shell here, and no code field: invite links are opened, not typed.
 */
export function SignIn() {
  useTitle("Sign in");
  const auth = useAuth();
  const location = useLocation();
  const runtime = useRuntime();
  const { workspace } = useCurrentWorkspace();
  const [view, setView] = useState<View>("default");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<"google" | "guest" | null>(null);
  const [guestStart, setGuestStart] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [retrying, setRetrying] = useState(false);
  const offlineTitleRef = useRef<HTMLDivElement>(null);
  const failureRef = useRef<HTMLParagraphElement>(null);

  const isOffline = !runtime.online;
  // A state card replaces the one that had focus: move focus to the new card's title or message so it is announced.
  useEffect(() => {
    if (isOffline) offlineTitleRef.current?.focus();
  }, [isOffline]);
  useEffect(() => {
    if (view === "google-failed" || view === "email-failed") failureRef.current?.focus();
  }, [view]);

  // Where to go after a successful sign-in: the page they came for, else their workspace.
  const from = (location.state as { from?: string } | null)?.from;
  if (auth.status === "signed-in" && workspace) {
    if (guestStart) return <Navigate to={`/w/${workspace.id}/welcome`} replace />;
    return <Navigate to={pendingJoinLink() ?? returnPath(from, workspace.id, homePath(workspace))} replace />;
  }

  // Between a successful sign-in and the workspace being ready the buttons must not be live again.
  if (auth.status === "loading" || auth.status === "signed-in") return <Opening />;

  const offline = !runtime.online;

  async function google() {
    setBusy("google");
    try {
      await auth.signInWithGoogle();
    } catch (error) {
      // Offline shows the offline card on its own; any other failure, including a network error while the browser still reports online, says so.
      setView(error instanceof AuthError && error.failure === "offline" && !runtime.online ? "default" : "google-failed");
    } finally {
      setBusy(null);
    }
  }

  async function guest() {
    setBusy("guest");
    try {
      setGuestStart(true);
      await auth.continueAsGuest();
    } catch {
      setGuestStart(false);
      setView("google-failed");
    } finally {
      setBusy(null);
    }
  }

  async function sendLink(address: string) {
    try {
      await auth.sendEmailLink(address);
      setEmail(address);
      setView("sent");
      announce("Check your email");
      requestAnimationFrame(() => headingRef.current?.focus());
    } catch {
      setView("email-failed");
    }
  }

  async function resend() {
    try {
      await auth.sendEmailLink(email);
      toast("Link sent again");
    } catch {
      setView("email-failed");
    }
  }

  async function tryAgain() {
    setRetrying(true);
    await checkConnection();
    setRetrying(false);
  }

  let card: ReactNode;
  if (offline) {
    card = (
      <div className="space-y-4">
        <Alert variant="neutral" role="status">
          <CloudOff />
          <AlertTitle ref={offlineTitleRef} tabIndex={-1} className="line-clamp-none font-semibold outline-none">
            You're offline
          </AlertTitle>
          <AlertDescription>
            Signing in needs the internet the first time. After that, the app opens offline and your downloaded packs work on this device.
          </AlertDescription>
        </Alert>
        <Button size="lg" className="h-10 w-full pointer-coarse:h-11" onClick={() => void tryAgain()} disabled={retrying}>
          {retrying ? <Spinner aria-hidden /> : <RefreshCw aria-hidden />}
          Try again
        </Button>
      </div>
    );
  } else if (view === "sent") {
    card = (
      <CheckYourEmail
        email={email}
        headingRef={headingRef}
        onResend={() => void resend()}
        onDifferent={() => {
          setView("default");
          requestAnimationFrame(() => {
            emailRef.current?.focus();
            emailRef.current?.select();
          });
        }}
      />
    );
  } else {
    card = (
      <div className="space-y-5">
        <div className="space-y-1">
          <h2 className="font-display text-title-m font-semibold">Sign in</h2>
          <p className="text-body text-muted-foreground">Use the same account on every device. Your packs and progress follow you.</p>
        </div>

        {view === "google-failed" && (
          <p ref={failureRef} tabIndex={-1} role="alert" className="flex items-start gap-2 text-body text-destructive">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            Sign-in didn't finish. Try again, or use an email link instead.
          </p>
        )}
        {view === "email-failed" && (
          <p ref={failureRef} tabIndex={-1} role="alert" className="flex items-start gap-2 text-body text-destructive">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            That didn't work. Try again.
          </p>
        )}

        <Button variant="secondary" size="lg" className="h-10 w-full gap-2 border pointer-coarse:h-11" onClick={() => void google()} disabled={busy === "google"} aria-busy={busy === "google"}>
          {busy === "google" ? <Spinner aria-hidden /> : <GoogleMark />}
          {busy === "google" ? "Signing you in…" : "Continue with Google"}
        </Button>

        <div className="flex items-center gap-3 text-caption text-muted-foreground" role="separator" aria-orientation="horizontal">
          <span aria-hidden className="h-px flex-1 bg-border" />
          or
          <span aria-hidden className="h-px flex-1 bg-border" />
        </div>

        <EmailForm onSubmit={sendLink} initialValue={email} inputRef={emailRef} />

        <div className="space-y-2 text-center">
          <Button variant="ghost" className="h-10 w-full pointer-coarse:h-11" onClick={() => void guest()} disabled={busy === "guest"} aria-busy={busy === "guest"}>
            {busy === "guest" && <Spinner aria-hidden />}
            Try as a guest
          </Button>
          <p className="text-caption text-muted-foreground">Guests can keep everything by creating an account later.</p>
        </div>
      </div>
    );
  }

  return (
    <main className="grid min-h-dvh bg-background max-[899px]:content-start min-[900px]:grid-cols-2">
      <div className="flex flex-col justify-center gap-6 border-b bg-card px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-6 min-[900px]:border-r min-[900px]:border-b-0 min-[900px]:items-start min-[900px]:p-16">
        <div className="mx-auto w-full max-w-[520px] space-y-6 min-[900px]:mx-0 min-[900px]:ml-auto">
          <ProductMark label="Learning OS" className="size-10 min-[900px]:size-12" />
          <h1 className="font-display text-[26px] leading-[34px] font-semibold min-[900px]:text-display">
            Study from your own course material, online or off.
          </h1>
          <ul className="hidden space-y-4 min-[900px]:block">
            {PITCH.map((item) => (
              <li key={item.lead} className="text-body-l">
                <strong className="font-semibold">{item.lead}</strong> <span className="text-muted-foreground">{item.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex flex-col items-center justify-center gap-4 px-4 py-8 min-[900px]:p-16">
        <Card className="w-full max-w-[400px] py-0">
          <CardContent className="p-5 min-[600px]:p-7">{card}</CardContent>
        </Card>
        <div className="w-full max-w-[400px] space-y-2 text-center text-caption text-muted-foreground">
          <p>Got an invite link from your teacher? Open it on this device to join.</p>
          <p className="hidden min-[600px]:block">By continuing you agree to the Terms and Privacy notice.</p>
        </div>
      </div>
    </main>
  );
}
