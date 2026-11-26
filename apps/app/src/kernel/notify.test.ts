import { beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { dismissNotice, notify } from "./live";

beforeEach(() => {
  toast.mockClear();
  toast.dismiss.mockClear();
});

describe("notify", () => {
  it("shows a notice about the person's work for long enough to read", () => {
    notify("Gave up on a waiting task");
    expect(toast).toHaveBeenCalledWith("Gave up on a waiting task", { duration: 15_000 });
  });

  it("can update one notice in place and take it back", () => {
    notify("Getting this device ready: 25%", { id: "device-setup", duration: Infinity });
    expect(toast).toHaveBeenCalledWith("Getting this device ready: 25%", { duration: Infinity, id: "device-setup" });
    dismissNotice("device-setup");
    expect(toast.dismiss).toHaveBeenCalledWith("device-setup");
  });
});
