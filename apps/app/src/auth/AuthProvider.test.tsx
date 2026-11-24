import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * How AuthProvider wires learner sync to sign-in: an account uploads, a guest does not, signing out stops, and linking a guest
 * to an account (which fires no auth event) starts it through `refresh`.
 */
const h = vi.hoisted(() => {
  let listener: ((user: unknown) => void) | null = null;
  const auth = { currentUser: null as unknown };
  return {
    auth,
    fire: (user: unknown) => listener?.(user),
    onAuthStateChanged: (_auth: unknown, cb: (user: unknown) => void) => {
      listener = cb;
      return () => {
        listener = null;
      };
    },
    startLearnerSync: vi.fn(),
    stopLearnerSync: vi.fn(),
    flushLearnerSync: vi.fn(async () => undefined),
    signInAnonymously: vi.fn(async () => undefined),
    linkWithPopup: vi.fn(async () => undefined),
    reconcileDevice: vi.fn(async () => ({ change: "none" })),
    firestore: { name: "firestore" },
  };
});

vi.mock("firebase/auth", () => ({
  EmailAuthProvider: {},
  GoogleAuthProvider: class {},
  isSignInWithEmailLink: () => false,
  linkWithCredential: vi.fn(),
  linkWithPopup: h.linkWithPopup,
  onAuthStateChanged: h.onAuthStateChanged,
  sendSignInLinkToEmail: vi.fn(),
  signInAnonymously: h.signInAnonymously,
  signInWithCredential: vi.fn(),
  signInWithEmailLink: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("./firebase", () => ({ isConfigured: true, getServices: () => ({ auth: h.auth, db: h.firestore }) }));
vi.mock("@/sync/learnerSync", () => ({ startLearnerSync: h.startLearnerSync, stopLearnerSync: h.stopLearnerSync, flushLearnerSync: h.flushLearnerSync }));
vi.mock("./accounts", () => ({ reconcileDevice: h.reconcileDevice }));
vi.mock("@/kernel/runtime", () => ({ clearSessionState: vi.fn(), refreshDeviceStatus: vi.fn(async () => undefined), setSessionOwner: vi.fn() }));

import { AuthProvider, useAuth, type AuthApi } from "./AuthProvider";

let api: AuthApi;
function Probe() {
  api = useAuth();
  return null;
}
const mount = () => render(<AuthProvider><Probe /></AuthProvider>);
const account = { uid: "u1", isAnonymous: false, reload: vi.fn(async () => undefined) };
const guest = { uid: "g1", isAnonymous: true, reload: vi.fn(async () => undefined) };

beforeEach(() => {
  vi.clearAllMocks();
  h.auth.currentUser = null;
});

describe("AuthProvider sync wiring", () => {
  it("starts learner sync for a signed-in account, with that person's uid", async () => {
    mount();
    await act(async () => h.fire(account));
    expect(h.startLearnerSync).toHaveBeenCalledWith(h.firestore, "u1");
    expect(h.stopLearnerSync).not.toHaveBeenCalled();
    expect(api.status).toBe("ready");
  });

  it("does not upload for a guest, and stops any sync still running", async () => {
    mount();
    await act(async () => h.fire(guest));
    expect(h.startLearnerSync).not.toHaveBeenCalled();
    expect(h.stopLearnerSync).toHaveBeenCalledTimes(1);
    expect(api.isGuest).toBe(true);
  });

  it("stops on sign-out and starts a guest session in its place", async () => {
    mount();
    await act(async () => h.fire(account));
    await act(async () => h.fire(null));
    expect(h.stopLearnerSync).toHaveBeenCalled();
    expect(h.signInAnonymously).toHaveBeenCalledTimes(1);
    expect(api.status).toBe("loading");
  });

  it("reconciles the device database for every sign-in before anything else is shown", async () => {
    mount();
    await act(async () => h.fire(account));
    expect(h.reconcileDevice).toHaveBeenCalledWith(account, expect.anything());
  });

  it("linking a guest to Google fires no auth event, so refresh starts the sync", async () => {
    mount();
    await act(async () => h.fire(guest));
    // The guest becomes an account on the same user object.
    const linked = { ...guest, isAnonymous: false };
    h.auth.currentUser = guest;
    h.linkWithPopup.mockImplementationOnce(async () => {
      h.auth.currentUser = linked;
    });
    await act(async () => api.upgradeWithGoogle());
    expect(h.startLearnerSync).toHaveBeenCalledWith(h.firestore, "g1");
    expect(h.reconcileDevice).toHaveBeenCalledWith(linked, expect.anything());
  });

  it("signing out uploads the last progress first", async () => {
    mount();
    await act(async () => h.fire(account));
    h.auth.currentUser = account;
    const order: string[] = [];
    h.flushLearnerSync.mockImplementationOnce(async () => void order.push("flush"));
    const { signOut } = await import("firebase/auth");
    vi.mocked(signOut).mockImplementationOnce(async () => void order.push("signOut"));
    await act(async () => api.signOutUser());
    expect(order).toEqual(["flush", "signOut"]);
  });
});
