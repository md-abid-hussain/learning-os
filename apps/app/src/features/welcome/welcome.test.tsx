import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { MotionProvider } from "@/lib/motion";
import { ThemeProvider } from "@/lib/theme";
import { hasEntered, markEntered, resetEnteredCache } from "./entered";
import { FAQ } from "./content";
import { Component } from "./WelcomePage";

beforeEach(async () => {
  // jsdom has no IntersectionObserver; the vendored gradient text and scroll reveals ask for one.
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } });
  resetEnteredCache();
  await db.kv.clear();
});

describe("front door", { timeout: 30_000 }, () => {
  it("is open to a first visit and closed once the visitor has chosen", async () => {
    expect(await hasEntered()).toBe(false);
    await markEntered();
    resetEnteredCache();
    expect(await hasEntered()).toBe(true);
    expect((await db.kv.get("los.entered"))?.value).toBe(true);
  });

  it("renders the page, records the choice on Continue as guest, and goes home", async () => {
    const router = createMemoryRouter([
      { path: "/welcome", Component },
      { path: "/", element: <p>home</p> },
    ], { initialEntries: ["/welcome"] });
    render(
      <ThemeProvider>
        <MotionProvider initial="off">
          <RouterProvider router={router} />
        </MotionProvider>
      </ThemeProvider>,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Turn what you need to learn");
    expect(screen.getAllByRole("button", { name: "Sign in" }).length).toBeGreaterThan(0);
    await userEvent.click(screen.getAllByRole("button", { name: "Continue as guest" })[0]!);
    expect(await screen.findByText("home")).toBeTruthy();
    expect(await hasEntered()).toBe(true);
  });

  it("collapses every FAQ answer until asked", async () => {
    const router = createMemoryRouter([{ path: "/welcome", Component }], { initialEntries: ["/welcome"] });
    render(
      <ThemeProvider>
        <MotionProvider initial="off">
          <RouterProvider router={router} />
        </MotionProvider>
      </ThemeProvider>,
    );
    const q = screen.getByRole("button", { name: FAQ[0].q });
    expect(q.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(q);
    expect(q.getAttribute("aria-expanded")).toBe("true");
  });
});
