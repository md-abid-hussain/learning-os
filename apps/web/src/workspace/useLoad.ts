import { useCallback, useEffect, useState } from "react";

export type Loaded<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "error"; code: string };

/** A read that can be tried again. `key` says when its inputs change; until the new read arrives nothing of the old one is shown. */
export function useLoad<T>(read: () => Promise<T>, key: string): { load: Loaded<T>; reload(): void } {
  const [state, setState] = useState<{ key: string; load: Loaded<T> }>({ key, load: { status: "loading" } });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    read().then(
      (value) => alive && setState({ key, load: { status: "ready", value } }),
      (error: unknown) => alive && setState({ key, load: { status: "error", code: (error as { code?: string } | null)?.code ?? "offline" } }),
    );
    return () => {
      alive = false;
    };
    // `read` is rebuilt every render; the key and the tick say when to read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { load: state.key === key ? state.load : { status: "loading" }, reload };
}

/** What to tell a person about a failed workspace action. The server's own text never reaches the screen. */
export const GROUP_MESSAGE: Record<string, string> = {
  offline: "You're offline, or the server didn't answer. Try again when you're back online.",
  denied: "Your role can't do this in this workspace.",
  invalid: "That didn't look right. Check it and try again.",
  guest: "Create an account first. Guests can't create or join workspaces.",
  expired: "This invite link has expired.",
  "used-up": "This invite link has been used up.",
};
export const groupMessage = (error: unknown): string => GROUP_MESSAGE[(error as { code?: string } | null)?.code ?? "offline"] ?? GROUP_MESSAGE.offline!;
