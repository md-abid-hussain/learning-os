// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("qrcode", () => ({ default: { toString: async () => "<svg xmlns='http://www.w3.org/2000/svg'/>" } }));
const group = vi.hoisted(() => ({ role: "teacher" as string, myBatchIds: ["b1"] as string[] }));
vi.mock("@/workspace/useGroup", async () => {
  const actual = await vi.importActual<typeof import("@/workspace/useGroup")>("@/workspace/useGroup");
  return { ...actual, useGroup: () => ({ db: {}, person: { uid: "me" }, workspace: { id: "wAbCdEfGhIjKlMnOpQrS", name: "Bright Path", role: group.role }, myBatchIds: group.myBatchIds }) };
});
const created = vi.hoisted(() => vi.fn(async () => "abcdefghijklmnopqrstuv"));
vi.mock("@/workspace/groups", async () => ({ ...(await vi.importActual<object>("@/workspace/groups")), createInvite: created }));

const { InviteDialog } = await import("./Invites");

const batches = [
  { id: "b1", name: "Batch 8A", createdAt: 1 },
  { id: "b2", name: "Batch 8B", createdAt: 2 },
];

function open(defaultBatchId?: string) {
  return render(<InviteDialog open onOpenChange={() => undefined} batches={batches} defaultBatchId={defaultBatchId} onCreated={() => undefined} />);
}

beforeEach(() => {
  group.role = "teacher";
  group.myBatchIds = ["b1"];
  created.mockClear();
});
afterEach(cleanup);

describe("InviteDialog", () => {
  it("lets a Teacher invite learners to their own batches only, and not before a batch is chosen", async () => {
    const user = userEvent.setup();
    open();
    expect(screen.queryByLabelText("Role")).toBeNull(); // learners is the only role they have
    expect(screen.getByRole("checkbox", { name: "Batch 8A" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Batch 8B" })).toBeNull();
    const create = screen.getByRole("button", { name: "Create link" });
    expect(create).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("checkbox", { name: "Batch 8A" }));
    expect(create).toHaveProperty("disabled", false);
    await user.click(create);
    expect(created).toHaveBeenCalledWith({}, { uid: "me" }, { id: "wAbCdEfGhIjKlMnOpQrS", name: "Bright Path", role: "teacher" }, { role: "learner", batchIds: ["b1"], maxUses: 30, days: 14 });
  });

  it("shows the link and a QR code after creating, with no code to type", async () => {
    const user = userEvent.setup();
    open("b1");
    await user.click(screen.getByRole("button", { name: "Create link" }));
    const link = (await screen.findByLabelText("Invite link")) as HTMLInputElement;
    expect(link.value).toMatch(/\/join\/wAbCdEfGhIjKlMnOpQrS\.abcdefghijklmnopqrstuv$/);
    await waitFor(() => expect(screen.getByAltText("QR code for the invite link")).toBeTruthy());
  });

  it("offers an Admin teacher and learner invites but never an admin one, and the Owner all three; staff invites work once", async () => {
    group.role = "admin";
    const user = userEvent.setup();
    const { unmount } = open();
    const roles = () => [...(screen.getByLabelText("Role") as HTMLSelectElement).options].map((o) => o.text);
    expect(roles()).toEqual(["Learner", "Teacher"]);
    await user.selectOptions(screen.getByLabelText("Role"), "teacher");
    expect(screen.getByText("A teacher link works once, for one person.")).toBeTruthy();
    unmount();
    group.role = "owner";
    open();
    expect(roles()).toEqual(["Learner", "Teacher", "Admin"]);
  });
});
