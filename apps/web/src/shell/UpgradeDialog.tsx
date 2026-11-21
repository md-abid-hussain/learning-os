import { useEffect, useRef, useState, type ReactNode } from "react";
import { CloudOff } from "lucide-react";
import type { AuthCredential } from "firebase/auth";
import { toast } from "sonner";
import { AuthError, useAuth } from "@/auth/AuthProvider";
import { CheckYourEmail, EmailForm, GoogleMark } from "@/auth/parts";
import { useRuntime } from "@/ai/runtime";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Spinner } from "@/components/ui/spinner";
import { useViewport } from "@/lib/platform";
import { useOverlay } from "@/lib/useOverlay";

type Step = "keep" | "email" | "sent" | "linking" | "exists" | "copying";

/**
 * Keep your work: turns a guest into a full account by linking the anonymous account, so the guest's
 * Personal workspace and everything in it stay the same. A Dialog on desktop and tablet, a Drawer on a phone.
 * Opens with `?account=create`.
 */
export function UpgradeDialog() {
  const { open, setOpen } = useOverlay("account", "create");
  const auth = useAuth();
  const { online } = useRuntime();
  const phone = useViewport() === "phone";
  const [step, setStep] = useState<Step>("keep");
  const [failure, setFailure] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [existing, setExisting] = useState<{ email?: string; credential?: AuthCredential } | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setStep("keep");
      setFailure(null);
    }
  }, [open]);

  // Once the person is no longer a guest the dialog has nothing to say. Closing is an effect, not a render-time call.
  const finished = !auth.user?.isAnonymous && step !== "linking" && step !== "copying";
  useEffect(() => {
    if (finished && open) setOpen(false);
  }, [finished, open, setOpen]);
  if (finished) return null;

  async function google() {
    setFailure(null);
    setStep("linking");
    try {
      await auth.upgradeWithGoogle();
      setOpen(false);
      toast("Your work is saved to your account");
    } catch (error) {
      if (error instanceof AuthError && error.failure === "exists") {
        setExisting(error.detail ?? null);
        setStep("exists");
      } else {
        setStep("keep");
        setFailure("Sign-in didn't finish. Try again, or use an email link instead.");
      }
    }
  }

  async function sendLink(address: string) {
    setFailure(null);
    try {
      await auth.sendEmailLink(address, { keepGuestWork: true });
      setEmail(address);
      setStep("sent");
    } catch {
      setFailure("That didn't work. Try again.");
    }
  }

  async function copyAndSignIn() {
    if (!existing?.credential) return;
    setStep("copying");
    try {
      const { copied } = await auth.signInAndCopyGuestWork(existing.credential);
      setOpen(false);
      toast(copied ? "Your guest work is now in your Personal workspace" : "You're signed in, but your guest work couldn't be copied.");
    } catch {
      setStep("exists");
      setFailure("Sign-in didn't finish. Try again, or use an email link instead.");
    }
  }

  const busy = step === "linking" || step === "copying";
  let title = "Keep your work";
  let description = "Create an account to keep your packs and progress and use them on your other devices.";
  let body: ReactNode;
  let footer: ReactNode = null;

  if (step === "exists" || step === "copying") {
    title = "You already have an account";
    description = `${existing?.email ?? "That address"} already has an account. Sign in to it, and we'll copy your guest packs and progress into its Personal workspace.`;
    footer = (
      <>
        <Button variant="ghost" onClick={() => setOpen(false)} disabled={step === "copying"} className="pointer-coarse:h-11">
          Cancel
        </Button>
        <Button autoFocus onClick={() => void copyAndSignIn()} disabled={step === "copying"} aria-busy={step === "copying"} className="pointer-coarse:h-11">
          {step === "copying" && <Spinner aria-hidden />}
          {step === "copying" ? "Copying…" : "Sign in and copy my work"}
        </Button>
      </>
    );
    body = failure && <p role="alert" className="text-body text-destructive">{failure}</p>;
  } else if (step === "sent") {
    title = "Check your email";
    body = (
      <CheckYourEmail
        showHeading={false}
        email={email}
        onResend={() => void sendLink(email)}
        onDifferent={() => {
          setStep("email");
          requestAnimationFrame(() => {
            emailRef.current?.focus();
            emailRef.current?.select();
          });
        }}
      />
    );
  } else {
    body = (
      <div className="space-y-3">
        {!online && (
          <Alert variant="neutral" role="status">
            <CloudOff />
            <AlertTitle className="line-clamp-none font-semibold">You're offline</AlertTitle>
            <AlertDescription>Creating an account needs the internet. Your work stays saved on this device.</AlertDescription>
          </Alert>
        )}
        {failure && (
          <p role="alert" className="text-body text-destructive">
            {failure}
          </p>
        )}
        {step === "email" ? (
          <EmailForm autoFocus onSubmit={sendLink} initialValue={email} inputRef={emailRef} disabled={!online} />
        ) : (
          <>
            <Button variant="secondary" size="lg" autoFocus className="h-10 w-full gap-2 border pointer-coarse:h-11" onClick={() => void google()} disabled={!online || busy} aria-busy={step === "linking"}>
              {step === "linking" ? <Spinner aria-hidden /> : <GoogleMark />}
              {step === "linking" ? "Saving your work…" : "Continue with Google"}
            </Button>
            <Button size="lg" className="h-10 w-full pointer-coarse:h-11" onClick={() => setStep("email")} disabled={!online || busy}>
              Email me a sign-in link
            </Button>
          </>
        )}
      </div>
    );
  }

  const onOpenChange = (next: boolean) => {
    if (!next && busy) return;
    setOpen(next);
  };

  if (phone) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-display text-title-s">{title}</DrawerTitle>
            <DrawerDescription className={step === "sent" ? "sr-only" : undefined}>{description}</DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 px-4">{body}</div>
          <div className="flex flex-col gap-2 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {footer}
            {step !== "exists" && step !== "copying" && (
              <DrawerClose asChild>
                <Button variant="ghost" className="h-11 w-full">
                  Close
                </Button>
              </DrawerClose>
            )}
          </div>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={step !== "exists" && step !== "copying"} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-title-s">{title}</DialogTitle>
          <DialogDescription className={step === "sent" ? "sr-only" : undefined}>{description}</DialogDescription>
        </DialogHeader>
        {body}
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}
