import { Mail } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { AuthError, useAuth } from "@/auth/AuthProvider";
import { AUTH_WORDS } from "@/auth/errors";
import { takeAfterSignIn } from "@/auth/pendingJoin";
import { useRuntime } from "@/kernel/runtime";
import { useTitle } from "@/lib/useTitle";
import { GoogleMark } from "./GoogleMark";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;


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
      if (!(e instanceof AuthError && e.failure === "cancelled")) setError(AUTH_WORDS[e instanceof AuthError ? e.failure : "other"]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shellless
      title={keep ? "Keep your work" : "Sign in"}
      lead={keep ? "You're using Learning OS as a guest. Make an account and everything you've done stays, and follows you to other devices." : "Sign in to keep your courses and progress, and to study on more than one device."}
    >
      {!online && <p className="rounded-[8px] bg-surface-2 px-3 py-2 text-small text-ink-2">You are offline. Signing in needs the internet the first time.</p>}

      <div className="flex flex-col gap-3.5">
        <Button
          variant="outline"
          disabled={busy || !online}
          className="h-10 w-full gap-2.5 shadow-[0_1px_2px_rgb(16_17_20/.05)]"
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

        <div aria-hidden="true" className="flex items-center gap-3 text-caption text-ink-2">
          <span className="h-px flex-1 bg-line" />
          or
          <span className="h-px flex-1 bg-line" />
        </div>

        {sent ? (
          <div role="status" className="flex flex-col gap-1 rounded-[12px] border border-line px-4 pb-3 pt-3.5">
            <span className="text-body font-medium">Check your email</span>
            <span className="text-small text-ink-2">We sent a sign-in link to {sent}. Open it on this device.</span>
            <Button variant="ghost" size="sm" className="-ml-2.5 mt-1.5 self-start" onClick={() => setSent(null)}>
              Use a different address
            </Button>
          </div>
        ) : (
          <form
            className="flex flex-col gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!EMAIL.test(email.trim())) return setError("Enter an email address, like you@example.com.");
              void run(async () => {
                await auth.sendEmailLink(email.trim(), { keepGuestWork: keep });
                setSent(email.trim());
              });
            }}
          >
            <label htmlFor="signin-email" className="text-small font-medium">
              Email
            </label>
            <input id="signin-email" value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" placeholder="you@example.com" className="h-10 w-full rounded-[10px] border border-line bg-surface px-3 text-[14px] text-ink placeholder:text-ink-2" />
            <Button type="submit" disabled={busy || !online} className="mt-1 h-10 w-full">
              <Mail aria-hidden="true" /> Email me a link
            </Button>
          </form>
        )}
        {error && (
          <p role="alert" className="text-small text-danger">
            {error}
          </p>
        )}
      </div>

      <p className="border-t border-line pt-4 text-small text-ink-2">{keep ? "Not now? Everything keeps working as a guest, on this device only. If you leave without an account, this device's work is deleted." : "Your notes and progress stay on this device first and sync to your account."}</p>
    </Shellless>
  );
}

function Shellless({ title, lead, children }: { title: string; lead?: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-[400px] flex-col gap-6 pt-12">
      <header className="flex flex-col gap-1.5">
        <h1 className="text-h1">{title}</h1>
        {lead && <p className="text-body text-ink-2">{lead}</p>}
      </header>
      {children}
    </div>
  );
}
