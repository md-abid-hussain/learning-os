import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import { clearSessionState, onSessionCleared, setSessionOwner } from "./runtime";

describe("onSessionCleared", () => {
  it("fires on sign-out and when another person takes over, not on the first sign-in or a repeat", () => {
    (globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory();
    const listener = vi.fn();
    const stop = onSessionCleared(listener);
    setSessionOwner("a"); // first sign-in: nobody to forget
    expect(listener).not.toHaveBeenCalled();
    setSessionOwner("a");
    expect(listener).not.toHaveBeenCalled();
    setSessionOwner("b"); // a different person
    expect(listener).toHaveBeenCalledTimes(1);
    clearSessionState("b"); // sign-out
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    clearSessionState();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
