import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let online = true;
vi.mock("@/kernel/runtime", () => ({ useRuntime: () => ({ online }) }));
import { OfflineNotice } from "./offline-notice";

beforeEach(() => (online = true));

describe("OfflineNotice", () => {
  it("says nothing online", () => {
    render(<OfflineNotice doing="Building units" then="It waits." />);
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("says plainly what needs a connection and what happens, offline", () => {
    online = false;
    render(<OfflineNotice doing="Building units" then="It runs when you are back online." />);
    expect(screen.getByRole("status").textContent).toBe("You are offline. Building units needs a connection. It runs when you are back online.");
  });
});
