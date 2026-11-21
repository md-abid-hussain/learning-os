// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { message: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const runtime = vi.hoisted(() => ({ device: "unsupported", online: true }));
vi.mock("@/ai/runtime", () => ({ useRuntime: () => runtime }));
const auth = vi.hoisted(() => ({ user: { uid: "me", displayName: "Mia", isAnonymous: false } as { uid: string; displayName: string; isAnonymous: boolean } | null }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("@/firebase", () => ({ getServices: () => ({ db: {} }) }));
const reload = vi.hoisted(() => vi.fn());
vi.mock("@/workspace/MembershipProvider", () => ({ useMemberships: () => ({ groups: [], status: "ready", reload }) }));
const groups = vi.hoisted(() => ({
  readInvite: vi.fn(),
  isMemberOf: vi.fn(async () => false),
  joinWithInvite: vi.fn(async () => "joined" as "joined" | "already"),
}));
vi.mock("@/workspace/groups", async () => ({ ...(await vi.importActual<object>("@/workspace/groups")), ...groups }));

const { Join } = await import("./Join");
const { inviteToken } = await import("@/workspace/groups");

const WID = "wAbCdEfGhIjKlMnOpQrS";
const CODE = "abcdefghijklmnopqrstuv";
const invite = (over: object = {}) => ({ workspaceName: "Bright Path Coaching", role: "learner", batchIds: ["b1"], expiresAt: Date.now() + 86_400_000, maxUses: 30, uses: 1, disabled: false, ...over });

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}
function renderJoin(token = inviteToken(WID, CODE)) {
  return render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[`/join/${token}`]}>
        <Routes>
          <Route path="/join/:token" element={<Join />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  );
}

beforeEach(() => {
  runtime.online = true;
  auth.user = { uid: "me", displayName: "Mia", isAnonymous: false };
  groups.readInvite.mockReset().mockResolvedValue(invite());
  groups.isMemberOf.mockReset().mockResolvedValue(false);
  groups.joinWithInvite.mockReset().mockResolvedValue("joined");
  toast.mockClear();
  reload.mockClear();
});
afterEach(cleanup);

describe("Join with an invite link", () => {
  it("confirms what is being joined and as whom before anything is written, then joins and switches workspace", async () => {
    const user = userEvent.setup();
    renderJoin();
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Join Bright Path Coaching?");
    expect(dialog.textContent).toContain("You'll join Bright Path Coaching as a Learner, in one batch. Your teacher will see your progress in this workspace.");
    expect(groups.joinWithInvite).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Join Bright Path Coaching"));
    await user.click(screen.getByRole("button", { name: "Join Bright Path Coaching" }));
    expect(groups.joinWithInvite).toHaveBeenCalledWith({}, { uid: "me", displayName: "Mia", isAnonymous: false }, WID, CODE);
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(`/w/${WID}/today`));
    expect(toast).toHaveBeenCalledWith("You joined Bright Path Coaching");
    expect(reload).toHaveBeenCalled();
  });

  it("lands a joining teacher on the teacher's first screen", async () => {
    groups.readInvite.mockResolvedValue(invite({ role: "teacher", batchIds: [], maxUses: 1, uses: 0 }));
    const user = userEvent.setup();
    renderJoin();
    expect((await screen.findByRole("dialog")).textContent).toContain("as a Teacher");
    await user.click(screen.getByRole("button", { name: "Join Bright Path Coaching" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(`/w/${WID}/home`));
  });

  it.each([
    [{ disabled: true }, "That invite link isn't valid", "Check you opened the whole link, or ask your teacher to send it again."],
    [{ expiresAt: Date.now() - 1000 }, "This invite link has expired", "Ask your teacher for a new link or QR code."],
    [{ uses: 30 }, "This invite link has been used up", "Ask your teacher for a new link or QR code."],
  ])("says why an invite can't be used (%j), never a raw error", async (over, title, body) => {
    groups.readInvite.mockResolvedValue(invite(over));
    renderJoin();
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain(title);
    expect(screen.getByRole("alert").textContent).toBe(body);
    expect(groups.joinWithInvite).not.toHaveBeenCalled();
  });

  it("treats a link with no such invite, or text that is not a link, as not valid", async () => {
    groups.readInvite.mockResolvedValue(null);
    renderJoin();
    expect((await screen.findByRole("dialog")).textContent).toContain("That invite link isn't valid");
    cleanup();
    renderJoin("not-a-link");
    expect((await screen.findByRole("dialog")).textContent).toContain("That invite link isn't valid");
  });

  it("says already a member without writing anything", async () => {
    groups.isMemberOf.mockResolvedValue(true);
    renderJoin();
    expect((await screen.findByRole("dialog")).textContent).toContain("You're already in this workspace");
    expect(groups.joinWithInvite).not.toHaveBeenCalled();
  });

  it("keeps a guest out and says how to get in", async () => {
    auth.user = { uid: "g", displayName: "", isAnonymous: true };
    renderJoin();
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Create an account to join");
    expect(groups.readInvite).not.toHaveBeenCalled();
  });

  it("shows a calm retry when the server can't be reached, and a rules refusal at the end reads as not valid", async () => {
    groups.readInvite.mockRejectedValueOnce({ code: "offline" });
    const user = userEvent.setup();
    renderJoin();
    expect((await screen.findByRole("dialog")).textContent).toContain("We couldn't check that link");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Join Bright Path Coaching?");
    groups.joinWithInvite.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "denied", name: "GroupError" }));
    await user.click(screen.getByRole("button", { name: "Join Bright Path Coaching" }));
    await waitFor(() => expect(screen.queryByText("Join Bright Path Coaching?")).toBeNull());
  });

  it("does not check anything while offline", async () => {
    runtime.online = false;
    renderJoin();
    expect(await screen.findByText("Checking an invite link needs the internet. Try again when you're online.")).toBeTruthy();
    expect(groups.readInvite).not.toHaveBeenCalled();
  });
});
