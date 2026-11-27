import { act, render, screen } from "@testing-library/react";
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
    moving: { value: false },
    consent: { value: false },
    agree: vi.fn(),
    take: vi.fn(),
    purgeLegacyPersonalKeys: vi.fn(),
    ensureToken: vi.fn(async () => true),
    hasWork: { value: true },
    takeCopied: vi.fn(() => false),
    upload: { value: "ok" as string },
    onlyTab: { value: true as boolean | null },
    lost: { value: null as string | null },
    terminate: vi.fn(async () => undefined),
    clearPersistence: vi.fn(async () => undefined),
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
vi.mock("@/sync/learnerSync", () => ({ startLearnerSync: h.startLearnerSync, stopLearnerSync: h.stopLearnerSync, flushLearnerSync: h.flushLearnerSync, uploadEverythingNow: async () => h.upload.value }));
vi.mock("./accounts", () => ({ guestHasWork: async () => h.hasWork.value, takeJustCopied: h.takeCopied, ensureAccountToken: h.ensureToken, reconcileDevice: h.reconcileDevice, removeDeviceData: h.removeDeviceData, purgeLegacyPersonalKeys: h.purgeLegacyPersonalKeys, whatWouldBeLost: async () => h.lost.value, willMoveGuestWork: () => h.moving.value, agreeToMoveGuestWork: h.agree, takeGuestMoveConsent: () => { h.take(); const c = h.consent.value; h.consent.value = false; return c; } }));
vi.mock("firebase/firestore", () => ({ terminate: h.terminate, clearIndexedDbPersistence: h.clearPersistence }));
vi.mock("@/kernel/runtime", () => ({ clearSessionState: h.clearSessionState, onlyThisTab: async () => h.onlyTab.value, refreshDeviceStatus: vi.fn(async () => undefined), setSessionOwner: vi.fn() }));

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
  h.upload.value = "ok";
  h.onlyTab.value = true;
  h.lost.value = null;
  h.moving.value = false;
  h.hasWork.value = true;
  h.consent.value = false;
  localStorage.clear();
});

describe("AuthProvider sync wiring", () => {
  it("starts learner sync for a signed-in account, with that person's uid", async () => {
    mount();
    h.auth.currentUser = account; // Firebase has the user in place before it fires the event
    await act(async () => h.fire(account));
    await expect((h.startLearnerSync.mock.calls.at(-1)![2] as () => Promise<boolean>)()).resolves.toBe(true);
    expect(h.ensureToken).toHaveBeenCalledWith(account);
    expect(h.startLearnerSync).toHaveBeenCalledWith(h.firestore, "u1", expect.any(Function));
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
    expect(h.reconcileDevice).toHaveBeenCalledWith(account, expect.anything(), { moveGuestWork: true });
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
    expect(h.startLearnerSync).toHaveBeenCalledWith(h.firestore, "g1", expect.any(Function));
    expect(h.reconcileDevice).toHaveBeenCalledWith(linked, expect.anything(), { moveGuestWork: false });
    // The token cached from the guest's time is replaced before each round's first write: sync is handed the check.
    const ready = h.startLearnerSync.mock.calls.at(-1)![2] as () => Promise<boolean>;
    await expect(ready()).resolves.toBe(true);
    expect(h.ensureToken).toHaveBeenCalledWith(linked);
    // ...and not for someone who is no longer signed in.
    h.auth.currentUser = null;
    await expect(ready()).resolves.toBe(false);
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

  it("checks everything is uploaded, clears Firestore's copy, removes everything of this person, signs out and reloads", async () => {
    mount();
    await act(async () => h.fire(account));
    h.auth.currentUser = account;
    const order: string[] = [];
    h.clearPersistence.mockImplementationOnce(async () => void order.push("firestore"));
    h.removeDeviceData.mockImplementationOnce(async () => void order.push("remove"));
    const { signOut } = await import("firebase/auth");
    vi.mocked(signOut).mockImplementationOnce(async () => void order.push("signOut"));
    await act(async () => api.signOutUser({ removeData: true }));
    expect(order).toEqual(["firestore", "remove", "signOut"]);
    expect(h.terminate).toHaveBeenCalledWith(h.firestore);
    expect(h.removeDeviceData).toHaveBeenCalledWith("u1", expect.anything());
    expect(h.clearSessionState).toHaveBeenCalledWith("u1");
    expect(reload).toHaveBeenCalled();
  });

  it.each([
    ["some work did not reach the account", (): void => void (h.upload.value = "left-behind"), "unsynced"],
    ["offline", (): void => void (h.upload.value = "offline"), "offline"],
    ["another tab is the one syncing", (): void => void (h.upload.value = "not-leader"), "other-tabs"],
    ["another tab is open", (): void => void (h.onlyTab.value = false), "other-tabs"],
    ["the browser cannot say which tabs are open", (): void => void (h.onlyTab.value = null), "other-tabs"],
    ["there is group-workspace work only here", (): void => void (h.lost.value = "group-work"), "group-work"],
    ["a test answer has not been sent", (): void => void (h.lost.value = "unsent-test"), "unsent-test"],
  ] as const)("removes nothing and signs nobody out when %s", async (_what, arrange, failure) => {
    mount();
    await act(async () => h.fire(account));
    h.auth.currentUser = account;
    arrange();
    await expect(act(async () => api.signOutUser({ removeData: true }))).rejects.toMatchObject({ failure });
    expect(h.removeDeviceData).not.toHaveBeenCalled();
    expect(h.terminate).not.toHaveBeenCalled();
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

  it("keep-my-work signs in with the link once (never links first, which would use the link up) and forgets the address after", async () => {
    mount();
    await act(async () => h.fire(guest));
    h.auth.currentUser = guest;
    await act(async () => api.sendEmailLink("a@b.c", { keepGuestWork: true }));
    await act(async () => api.completeEmailLink("https://x/finish", "a@b.c", { linkGuest: true }));
    expect(h.linkWithCredential).not.toHaveBeenCalled();
    expect(h.signInWithCredential).not.toHaveBeenCalled();
    expect(h.signInWithEmailLink).toHaveBeenCalledTimes(1);
    expect(h.signInWithEmailLink).toHaveBeenCalledWith(h.auth, "a@b.c", "https://x/finish");
    // They asked to keep their work: the move that follows the sign-in is not asked about again.
    expect(h.agree).toHaveBeenCalled();
    expect(api.storedEmail()).toBeNull();
    expect(api.storedKeepGuestWork()).toBe(false);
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

describe("bringing a guest's work into an account", () => {
  it("holds the app while it runs, and on failure keeps the work and offers to try again", async () => {
    h.moving.value = true;
    h.consent.value = true;
    let fail!: (e: unknown) => void;
    h.reconcileDevice.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    render(<AuthProvider><p>the app</p></AuthProvider>);
    await act(async () => h.fire(account));
    expect(screen.queryByText("the app")).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/Bringing your work into your account/);
    await act(async () => fail(new Error("disk full")));
    expect(screen.getByRole("alert").textContent).toMatch(/still on this device/);
    h.auth.currentUser = account;
    h.reconcileDevice.mockResolvedValueOnce({ change: "none" });
    await act(async () => screen.getByRole("button", { name: "Try again" }).click());
    expect(h.reconcileDevice).toHaveBeenCalledTimes(2);
    expect(screen.getByText("the app")).toBeTruthy();
  });

  it("does not hold the app when nothing is being moved", async () => {
    render(<AuthProvider><p>the app</p></AuthProvider>);
    await act(async () => h.fire(account));
    expect(screen.getByText("the app")).toBeTruthy();
  });
});

describe("asking before a guest's work is moved", () => {
  beforeEach(() => {
    h.auth.currentUser = account; // still signed in as that person when the check ends
  });

  it("asks, and Yes moves it", async () => {
    h.moving.value = true;
    render(<AuthProvider><p>the app</p></AuthProvider>);
    await act(async () => h.fire(account));
    expect(screen.getByRole("dialog").textContent).toMatch(/Bring this device's guest work into your account\?/);
    expect(h.reconcileDevice).not.toHaveBeenCalled();
    h.auth.currentUser = account;
    h.reconcileDevice.mockImplementationOnce(() => new Promise(() => undefined));
    await act(async () => screen.getByRole("button", { name: "Yes" }).click());
    expect(h.reconcileDevice).toHaveBeenCalledWith(account, expect.anything(), { moveGuestWork: true });
  });

  it("does not ask, and shows no moving screen, when the guest has nothing to bring", async () => {
    h.moving.value = true;
    h.hasWork.value = false;
    h.reconcileDevice.mockResolvedValueOnce({ change: "switched" });
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    h.auth.currentUser = account;
    render(<AuthProvider><p>the app</p></AuthProvider>);
    await act(async () => h.fire(account));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/Bringing your work/)).toBeNull();
    // The device still switches to the account (the empty guest copy is dropped), quietly.
    expect(h.reconcileDevice).toHaveBeenCalledWith(account, expect.anything(), { moveGuestWork: true });
    // No "your work is now in your account" notice for a guest who brought nothing, and the page starts again on the account.
    expect(h.takeCopied).toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("does nothing for a person who signed out while it checked", async () => {
    h.moving.value = true;
    h.hasWork.value = false;
    h.auth.currentUser = null; // no longer signed in as that person
    render(<AuthProvider><p>the app</p></AuthProvider>);
    await act(async () => h.fire(account));
    expect(h.reconcileDevice).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows nothing while it checks, and the question appears only when there is work", async () => {
    h.moving.value = true;
    h.hasWork.value = true;
    render(<AuthProvider><p>the app</p></AuthProvider>);
    await act(async () => h.fire(account));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByText("the app")).toBeNull();
  });

  it("No leaves the guest's work where it is", async () => {
    h.moving.value = true;
    render(<AuthProvider><p>the app</p></AuthProvider>);
    await act(async () => h.fire(account));
    h.auth.currentUser = account;
    await act(async () => screen.getByRole("button", { name: "No" }).click());
    expect(h.reconcileDevice).toHaveBeenCalledWith(account, expect.anything(), { moveGuestWork: false });
  });

  it("does not ask when they chose to keep their work for this sign-in", async () => {
    h.moving.value = true;
    h.consent.value = true;
    h.reconcileDevice.mockImplementationOnce(() => new Promise(() => undefined));
    render(<AuthProvider><p>the app</p></AuthProvider>);
    await act(async () => h.fire(account));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(h.reconcileDevice).toHaveBeenCalledWith(account, expect.anything(), { moveGuestWork: true });
  });

  it("a keep-my-work choice whose sign-in failed does not apply to a later sign-in", async () => {
    h.moving.value = true;
    mount();
    await act(async () => h.fire(guest));
    h.auth.currentUser = guest;
    h.signInWithEmailLink.mockRejectedValueOnce({ code: "auth/network-request-failed" });
    await expect(act(async () => api.completeEmailLink("https://x/finish", "a@b.c", { linkGuest: true }))).rejects.toBeDefined();
    expect(h.agree).toHaveBeenCalled();
    // The choice was given back when the sign-in failed: a later plain sign-in asks.
    expect(h.take).toHaveBeenCalled();
  });
});
