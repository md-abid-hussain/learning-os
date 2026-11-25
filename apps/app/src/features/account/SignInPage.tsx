import { Mail } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Reveal } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { AuthError, useAuth } from "@/auth/AuthProvider";
import { takeAfterSignIn } from "@/auth/pendingJoin";
import { useRuntime } from "@/kernel/runtime";
import { useTitle } from "@/lib/useTitle";
import { GoogleMark } from "./GoogleMark";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const WORDS: Record<AuthError["failure"], string> = {
  cancelled: "Sign-in was closed before it finished.",
  expired: "That link has expired. Ask for a new one.",
  "wrong-address": "That is not the address the link was sent to.",
  exists: "That account already exists. Sign in with it instead.",
  offline: "You are offline. Signing in needs the internet.",
  other: "That did not work. Try again.",
};

/**
 * Sign in or make an account. A guest keeps their work either way: "Keep my work" upgrades the same account, and signing in
 * to an existing account copies the guest's work across. Google or an email link; no passwords.
 */
export function Component() {
  useTitle("Sign in");
  const auth = useAuth();
  const { online } = useRuntime();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (auth.status === "unconfigured") {
    return (
      <Shellless title="Sign in">
        <p className="text-body text-ink-2">Accounts are not set up in this build, so everything stays on this device. Add the Firebase settings to apps/app/.env.local to turn them on.</p>
      </Shellless>
    );
  }
  if (auth.user && !auth.isGuest) {
    return (
      <Shellless title="You are signed in">
        <p className="text-body text-ink-2">{auth.user.email ?? auth.user.displayName ?? "Your account"}</p>
        <div className="flex gap-3">
          <Button asChild>
            <Link to="/">Go home</Link>
          </Button>
          <Button variant="outline" onClick={() => void auth.signOutUser()}>
            Sign out
          </Button>
        </div>
      </Shellless>
    );
  }

  const keep = auth.isGuest;
  const run = async (work: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await work();
    } catch (e) {
      if (!(e instanceof AuthError && e.failure === "cancelled")) setError(WORDS[e instanceof AuthError ? e.failure : "other"]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shellless title={keep ? "Keep your work" : "Sign in"}>
      <p className="max-w-[520px] text-body text-ink-2">
        {keep ? "You are using Learning OS as a guest. Make an account and everything you have done stays, and follows you to other devices." : "Sign in to keep your courses and progress, and to study on more than one device."}
      </p>
      {!online && <p className="rounded-control bg-surface-2 p-3 text-small text-ink-2">You are offline. Signing in needs the internet the first time.</p>}

      <Button
        variant="outline"
        disabled={busy || !online}
        className="h-12 w-full max-w-[420px] justify-center gap-3"
        onClick={() =>
          void run(async () => {
            if (keep) await auth.upgradeWithGoogle();
            else await auth.signInWithGoogle();
            navigate(takeAfterSignIn());
          })
        }
      >
        <GoogleMark className="size-[18px]" /> Continue with Google
      </Button>

      {sent ? (
        <div role="status" className="flex max-w-[420px] flex-col gap-2 rounded-card border border-line p-4">
          <div className="font-medium">Check your email</div>
          <p className="text-small text-ink-2">We sent a sign-in link to {sent}. Open it on this device.</p>
          <Button variant="ghost" size="sm" className="self-start" onClick={() => setSent(null)}>
            Use a different address
          </Button>
        </div>
      ) : (
        <form
          className="flex max-w-[420px] flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!EMAIL.test(email.trim())) return setError("Enter an email address, like you@example.com.");
            void run(async () => {
              await auth.sendEmailLink(email.trim(), { keepGuestWork: keep });
              setSent(email.trim());
            });
          }}
        >
          <label className="flex flex-col gap-1.5 text-small text-ink-2">
            Email
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" placeholder="you@example.com" className="h-12 rounded-control border border-line bg-surface px-3.5 text-body text-ink" />
          </label>
          <Button type="submit" disabled={busy || !online} className="self-start">
            <Mail aria-hidden="true" className="size-4" /> Email me a link
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
      <p className="max-w-[520px] text-small text-ink-2">{keep ? "Not now? Everything keeps working as a guest, on this device only. If you leave without an account, this device's work is deleted." : "Your notes and progress stay on this device first and sync to your account."}</p>
    </Shellless>
  );
}

function Shellless({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Reveal className="flex flex-col gap-5 pt-4">
      <h1 className="font-serif text-h2 sm:text-h1">{title}</h1>
      {children}
    </Reveal>
  );
}
