// @vitest-environment jsdom
import { act } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearPolicyState, followWorkspace, getPolicyState, setWorkspacePolicy } from "@/workspace/policyStore";
import { Policy } from "./Policy";

const save = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
vi.mock("@/workspace/useGroup", () => ({ useGroup: () => ({ db: {}, person: { uid: "a" }, workspace: { id: "g1", name: "Bright Path", role: "admin" }, myBatchIds: [] }) }));
vi.mock("@/workspace/policy", async () => ({ ...(await vi.importActual<object>("@/workspace/policy")), saveWorkspacePolicy: save }));

beforeEach(() => {
  save.mockReset().mockResolvedValue(undefined);
  clearPolicyState();
  followWorkspace("g1", "admin", false);
  act(() => setWorkspacePolicy("g1", { allowLinkSharing: false, deviceOnly: false }));
});
afterEach(cleanup);

describe("Policy screen", () => {
  it("shows what stops working when device-only is switched on, and saves the choice", async () => {
    const user = userEvent.setup();
    render(<Policy />);
    expect(screen.queryByText(/What stops working/)).toBeNull();
    await user.click(screen.getByRole("checkbox", { name: /Device only/ }));
    expect(screen.getByText(/What stops working/)).toBeTruthy();
    expect(screen.getByText(/PDFs, photos and long documents/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save policy" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({}, "g1", { allowLinkSharing: false, deviceOnly: true }));
    expect(getPolicyState().policy.deviceOnly).toBe(true);
  });

  it("saves a daily limit and who may share, and refuses a limit outside 1 to 1000", async () => {
    const user = userEvent.setup();
    render(<Policy />);
    await user.click(screen.getByRole("checkbox", { name: /Limit cloud runs/ }));
    const input = screen.getByRole("spinbutton");
    await user.clear(input);
    await user.type(input, "0");
    expect((screen.getByRole("button", { name: "Save policy" }) as HTMLButtonElement).disabled).toBe(true);
    await user.clear(input);
    await user.type(input, "12");
    await user.click(screen.getByRole("checkbox", { name: /copy-by-link/ }));
    await user.click(screen.getByRole("radio", { name: /Admins and Owners only/ }));
    await user.click(screen.getByRole("button", { name: "Save policy" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({}, "g1", { allowLinkSharing: true, deviceOnly: false, cloudCallsPerLearnerPerDay: 12, linkSharingBy: "admins" }));
  });

  it("says so when the server refuses and leaves the stored policy alone", async () => {
    save.mockRejectedValue({ code: "permission-denied" });
    const user = userEvent.setup();
    render(<Policy />);
    await user.click(screen.getByRole("checkbox", { name: /Device only/ }));
    await user.click(screen.getByRole("button", { name: "Save policy" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/role can't do this/);
    expect(getPolicyState().policy.deviceOnly).toBe(false);
  });
});
