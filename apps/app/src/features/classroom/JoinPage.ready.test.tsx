// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { MotionProvider } from "@/lib/motion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  person: { uid: "u1", isAnonymous: false } as { uid: string; isAnonymous: boolean },
  db: {} as object | null,
  readInvite: vi.fn(),
  join: vi.fn(),
}));

vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ status: "ready", isGuest: false, user: { uid: h.person.uid } }) }));
vi.mock("./lib/classes", () => ({ usePerson: () => ({ db: h.db, person: h.person }) }));
vi.mock("./lib/groups", async (orig) => ({
  ...(await orig<typeof import("./lib/groups")>()),
  readInvite: (...a: unknown[]) => h.readInvite(...a),
  isMemberOf: async () => false,
  joinWithInvite: (...a: unknown[]) => h.join(...a),
}));

import { Component as JoinPage } from "./JoinPage";

const TOKEN = `${"a".repeat(22)}.${"b".repeat(22)}`; // an obviously fake invite in the real format

const mount = () =>
  render(
    <MotionProvider initial="off">
      <MemoryRouter initialEntries={[`/join/${TOKEN}`]}>
        <Routes>
          <Route path="/join/:token" element={<JoinPage />} />
          <Route path="/classroom" element={<p>the class</p>} />
        </Routes>
      </MemoryRouter>
    </MotionProvider>,
  );

afterEach(cleanup);

beforeEach(() => {
  h.person = { uid: "u1", isAnonymous: false };
  h.db = {};
  h.readInvite.mockReset();
  h.readInvite.mockResolvedValue({ workspaceName: "QA class", expiresAt: Date.now() + 86_400_000, maxUses: 30, uses: 0, disabled: false });
  h.join.mockReset();
  h.join.mockResolvedValue(undefined);
});

describe("Join the class right after the account was made", () => {
  it("the button says the account is getting ready and cannot be pressed, instead of doing nothing", async () => {
    h.person = { uid: "u1", isAnonymous: true }; // signed in, but the page does not have the account as the person yet
    mount();
    const button = await screen.findByRole("button", { name: "Getting your account ready…" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Join the class" })).toBeNull();
  });

  it("once the account is the person, it joins (shows Joining, then the class)", async () => {
    mount();
    const button = await screen.findByRole("button", { name: "Join the class" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    await act(async () => button.click());
    expect(h.join).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("the class")).toBeTruthy();
  });

  it("a failed join says so (never silent)", async () => {
    h.join.mockRejectedValueOnce({ code: "expired" });
    mount();
    const button = await screen.findByRole("button", { name: "Join the class" });
    await act(async () => button.click());
    expect((await screen.findByRole("alert")).textContent).toMatch(/expired/);
  });
});
