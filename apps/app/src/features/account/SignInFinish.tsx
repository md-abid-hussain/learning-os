import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { AuthError, useAuth } from "@/auth/AuthProvider";
import { AUTH_WORDS } from "@/auth/errors";
import { takeAfterSignIn } from "@/auth/pendingJoin";
import { useTitle } from "@/lib/useTitle";

type View = "checking" | "ask-email" | "failed" | "bad-link";


/** Where an emailed sign-in link lands. It asks for the address only when this device did not send the link. */
export function Component() {
  useTitle("Signing in");
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [view, setView] = useState<View>("checking");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const href = location.href;

  const finish = async (address: string) => {
    try {
      await auth.completeEmailLink(href, address, { linkGuest: auth.storedKeepGuestWork() });
      navigate(takeAfterSignIn(), { replace: true });
    } catch (e) {
      const failure = e instanceof AuthError ? e.failure : "other";
      setError(AUTH_WORDS[failure]);
      // A wrong address can be typed again with the same link, and an offline try can be repeated online; anything else ends this link, so what was remembered for it goes.
      if (failure !== "wrong-address" && failure !== "offline") auth.forgetEmailLink();
      setView(failure === "wrong-address" ? "ask-email" : "failed");
    }
  };

  useEffect(() => {
    if (started.current || auth.status === "loading") return;
    started.current = true;
    if (auth.status === "unconfigured" || !auth.isEmailLink(href)) {
      // Not a sign-in link at all (or none can be finished here): nothing remembered for a link applies.
      auth.forgetEmailLink();
      return setView("bad-link");
    }
    const stored = auth.storedEmail();
    if (stored) void finish(stored);
    else setView("ask-email");
    // Once, when the link is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.status]);

  return (
    <div className="flex max-w-[520px] flex-col gap-5 pt-4">
      <h1 className="font-serif text-h2">{view === "checking" ? "Signing you in…" : view === "ask-email" ? "Confirm your email" : "That link did not work"}</h1>
      {view === "ask-email" && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            void finish(email.trim());
          }}
        >
          <p className="text-body text-ink-2">Type the address the link was sent to, so we know it is you.</p>
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" autoFocus className="h-12 rounded-control border border-line bg-surface px-3.5 text-body" aria-label="Email" />
          <Button type="submit" className="self-start" disabled={!email.includes("@")}>
            Continue
          </Button>
        </form>
      )}
      {(view === "failed" || view === "bad-link") && (
        <>
          <p className="text-body text-ink-2">{view === "bad-link" ? "This is not a valid sign-in link." : error}</p>
          <Button asChild className="self-start">
            <Link to="/sign-in">Back to sign in</Link>
          </Button>
        </>
      )}
      {view === "ask-email" && error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
