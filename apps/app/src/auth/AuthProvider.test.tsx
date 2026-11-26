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
    removeDeviceData: vi.fn(async () => undefined),
    purgeLegacyPersonalKeys: vi.fn(),
    sync: { value: "synced" as string },
    clearSessionState: vi.fn(),
    linkWithCredential: vi.fn(async () => undefined),
    signInWithCredential: vi.fn(async () => undefined),
    signInWithEmailLink: vi.fn(async () => undefined),
    sendSignInLinkToEmail: vi.fn(async () => undefined),
    firestore: { name: "firestore" },
  };
});

vi.mock("firebase/auth", () => ({
  EmailAuthProvider: { credentialWithLink: (email: string, href: string) => ({ email, href }) },
  GoogleAuthProvider: class {
    static credentialFromError() {
      return null;
    }
  },
  isSignInWithEmailLink: () => false,
  linkWithCredential: h.linkWithCredential,
  linkWithPopup: h.linkWithPopup,
  onAuthStateChanged: h.onAuthStateChanged,
  sendSignInLinkToEmail: h.sendSignInLinkToEmail,
  signInAnonymously: h.signInAnonymously,
  signInWithCredential: h.signInWithCredential,
  signInWithEmailLink: h.signInWithEmailLink,
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("./firebase", () => ({ isConfigured: true, getServices: () => ({ auth: h.auth, db: h.firestore }) }));
vi.mock("@/sync/learnerSync", () => ({ startLearnerSync: h.startLearnerSync, stopLearnerSync: h.stopLearnerSync, flushLearnerSync: h.flushLearnerSync }));
vi.mock("./accounts", () => ({ reconcileDevice: h.reconcileDevice, removeDeviceData: h.removeDeviceData, purgeLegacyPersonalKeys: h.purgeLegacyPersonalKeys }));
vi.mock("@/kernel/runtime", () => ({ clearSessionState: h.clearSessionState, getRuntimeState: () => ({ sync: h.sync.value }), refreshDeviceStatus: vi.fn(async () => undefined), setSessionOwner: vi.fn() }));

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
  h.sync.value = "synced";
  localStorage.clear();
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

describe("removing this person's data at sign-out", () => {
  const reload = vi.fn();
  beforeEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, reload, origin: "http://localhost" } });
  });

  it("uploads first, then removes everything of this person, signs out and starts again from a clean page", async () => {
    mount();
    await act(async () => h.fire(account));
    h.auth.currentUser = account;
    const order: string[] = [];
    h.flushLearnerSync.mockImplementationOnce(async () => void order.push("flush"));
    h.removeDeviceData.mockImplementationOnce(async () => void order.push("remove"));
    const { signOut } = await import("firebase/auth");
    vi.mocked(signOut).mockImplementationOnce(async () => void order.push("signOut"));
    await act(async () => api.signOutUser({ removeData: true }));
    expect(order).toEqual(["flush", "remove", "signOut"]);
    expect(h.removeDeviceData).toHaveBeenCalledWith("u1", expect.anything());
    expect(h.clearSessionState).toHaveBeenCalledWith("u1");
    expect(reload).toHaveBeenCalled();
  });

  it("removes nothing while some work has not reached the account, and says so", async () => {
    mount();
    await act(async () => h.fire(account));
    h.auth.currentUser = account;
    h.sync.value = "attention";
    await expect(act(async () => api.signOutUser({ removeData: true }))).rejects.toMatchObject({ failure: "unsynced" });
    expect(h.removeDeviceData).not.toHaveBeenCalled();
    const { signOut } = await import("firebase/auth");
    expect(signOut).not.toHaveBeenCalled();
  });

  it("an ordinary sign-out keeps this device's copy", async () => {
    mount();
    await act(async () => h.fire(account));
    h.auth.currentUser = account;
    await act(async () => api.signOutUser());
    expect(h.removeDeviceData).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("email links", () => {
  it("remembers the keep-my-work choice on this device, never in the link", async () => {
    mount();
    await act(async () => h.fire(guest));
    await act(async () => api.sendEmailLink("a@b.c", { keepGuestWork: true }));
    const settings = (h.sendSignInLinkToEmail.mock.calls[0] as unknown[])[2] as { url: string };
    expect(settings.url).not.toContain("keep");
    expect(api.storedKeepGuestWork()).toBe(true);
    expect(api.storedEmail()).toBe("a@b.c");
    await act(async () => api.sendEmailLink("a@b.c"));
    expect(api.storedKeepGuestWork()).toBe(false);
    api.forgetEmailLink();
    expect(api.storedEmail()).toBeNull();
  });

  it("links the guest when asked, and forgets the address after", async () => {
    mount();
    await act(async () => h.fire(guest));
    h.auth.currentUser = guest;
    await act(async () => api.sendEmailLink("a@b.c", { keepGuestWork: true }));
    await act(async () => api.completeEmailLink("https://x/finish", "a@b.c", { linkGuest: true }));
    expect(h.linkWithCredential).toHaveBeenCalled();
    expect(h.signInWithEmailLink).not.toHaveBeenCalled();
    expect(api.storedEmail()).toBeNull();
    expect(api.storedKeepGuestWork()).toBe(false);
  });

  it("signs in to the account that already has this address, carrying the guest's work, when linking finds it exists", async () => {
    mount();
    await act(async () => h.fire(guest));
    h.auth.currentUser = guest;
    h.linkWithCredential.mockRejectedValueOnce({ code: "auth/email-already-in-use" });
    await act(async () => api.completeEmailLink("https://x/finish", "a@b.c", { linkGuest: true }));
    expect(h.signInWithCredential).toHaveBeenCalledWith(h.auth, { email: "a@b.c", href: "https://x/finish" });
  });

  it("without linking, signs in with the link; a refusal reaches the screen as a plain failure", async () => {
    mount();
    await act(async () => h.fire(guest));
    await act(async () => api.completeEmailLink("https://x/finish", "a@b.c"));
    expect(h.signInWithEmailLink).toHaveBeenCalledWith(h.auth, "a@b.c", "https://x/finish");
    h.signInWithEmailLink.mockRejectedValueOnce({ code: "auth/expired-action-code" });
    await expect(act(async () => api.completeEmailLink("https://x/finish", "a@b.c"))).rejects.toMatchObject({ failure: "expired" });
  });
});
