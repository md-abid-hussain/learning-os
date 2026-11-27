import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let online = true;
let queue: { kept: boolean }[] = [];
vi.mock("@/kernel/runtime", () => ({ useRuntime: () => ({ online, queue }) }));
import { OfflineNotice } from "./offline-notice";

beforeEach(() => {
  online = true;
  queue = [];
});

describe("OfflineNotice", () => {
  it("offline with a task that is not kept: says only that it is lost, never that it is saved", () => {
    online = false;
    queue = [{ kept: false }];
    render(<OfflineNotice doing="Answering from your library" then="Your question is saved and runs when you are back online." />);
    const text = screen.getByRole("status").textContent!;
    expect(text).toBe("You are offline. Answering from your library needs a connection. A waiting task is not kept on this device, so it is lost if you close this tab.");
    expect(text).not.toMatch(/saved/);
  });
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
