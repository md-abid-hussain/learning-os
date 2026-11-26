// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { MotionProvider } from "@/lib/motion";
import { describe, expect, it, vi } from "vitest";

const readInvite = vi.fn();
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ status: "ready", isGuest: true, user: { uid: "g" } }) }));
vi.mock("./lib/classes", () => ({ usePerson: () => ({ db: {}, person: { uid: "g", isAnonymous: true } }) }));
vi.mock("./lib/groups", async (orig) => ({ ...(await orig<typeof import("./lib/groups")>()), readInvite: (...a: unknown[]) => readInvite(...a) }));

import { Component as JoinPage } from "./JoinPage";

const TOKEN = `${"a".repeat(22)}.${"b".repeat(22)}`; // an obviously fake invite in the real format

describe("a guest opening an invite link", () => {
  it("is asked to sign in and told who sees their progress, not that the link is invalid", async () => {
    render(
      <MotionProvider initial="off">
      <MemoryRouter initialEntries={[`/join/${TOKEN}`]}>
        <Routes>
          <Route path="/join/:token" element={<JoinPage />} />
        </Routes>
      </MemoryRouter>
      </MotionProvider>,
    );
    expect(await screen.findByRole("link", { name: "Sign in to join" })).toBeTruthy();
    expect(screen.getByText(/Teachers of this class can see your progress/)).toBeTruthy();
    expect(screen.queryByText(/isn't valid/)).toBeNull();
    expect(readInvite).not.toHaveBeenCalled();
    expect(localStorage.getItem("los.pendingJoin")).toContain(TOKEN);
  });
});
