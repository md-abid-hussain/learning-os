// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { RouteError } from "./RouteError";

describe("a screen that throws", () => {
  it("shows a plain message with Reload and Home, not the router's developer page", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const Boom = () => {
      throw new Error("chunk failed");
    };
    const router = createMemoryRouter([{ errorElement: <RouteError />, children: [{ path: "/", Component: Boom }] }]);
    render(<RouterProvider router={router} />);
    expect(await screen.findByText("That screen didn't load")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to Home" })).toBeTruthy();
    expect(screen.queryByText(/Hey developer/)).toBeNull();
  });

  it("puts focus on the heading, so it is read and the buttons come next", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const Boom = () => {
      throw new Error("chunk failed");
    };
    render(<RouterProvider router={createMemoryRouter([{ errorElement: <RouteError />, children: [{ path: "/", Component: Boom }] }])} />);
    const heading = await screen.findByRole("heading", { name: "That screen didn't load" });
    expect(document.activeElement).toBe(heading);
  });
});
