import { beforeEach, describe, expect, it, vi } from "vitest";

const getDoc = vi.fn();
vi.mock("firebase/firestore", () => ({
  doc: (...path: unknown[]) => ({ path }),
  getDoc: (...args: unknown[]) => getDoc(...args),
  serverTimestamp: () => ({ _methodName: "serverTimestamp" }),
  writeBatch: () => ({ set: vi.fn(), commit: vi.fn() }),
}));

import type { User } from "firebase/auth";
import type { Firestore } from "firebase/firestore";
import { openPersonalWorkspace, WorkspaceOpenError } from "./bootstrap";

const user = { uid: "ada" } as User;
const db = {} as Firestore;

beforeEach(() => {
  getDoc.mockReset();
});

describe("openPersonalWorkspace (MD-329)", () => {
  it("gives up after the deadline instead of waiting for the SDK, with a fixed reason", async () => {
    getDoc.mockReturnValue(new Promise(() => {})); // an unreachable server: the SDK would wait far longer
    const error = await openPersonalWorkspace(db, user, 20).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WorkspaceOpenError);
    expect((error as WorkspaceOpenError).reason).toBe("unreachable");
  });

  it("maps a refusal by the rules to 'denied' and never carries the SDK's text as the message", async () => {
    getDoc.mockRejectedValue(Object.assign(new Error("7 PERMISSION_DENIED: Missing or insufficient permissions for projects/x"), { code: "permission-denied" }));
    const error = (await openPersonalWorkspace(db, user, 1000).catch((e: unknown) => e)) as WorkspaceOpenError;
    expect(error.reason).toBe("denied");
    expect(error.message).not.toMatch(/PERMISSION_DENIED|projects\//);
  });

  it("maps anything else (offline, unavailable) to 'unreachable'", async () => {
    getDoc.mockRejectedValue(Object.assign(new Error("Failed to get document because the client is offline."), { code: "unavailable" }));
    const error = (await openPersonalWorkspace(db, user, 1000).catch((e: unknown) => e)) as WorkspaceOpenError;
    expect(error.reason).toBe("unreachable");
  });

  it("opens an existing workspace normally", async () => {
    getDoc.mockResolvedValueOnce({ exists: () => true, data: () => ({ role: "owner" }) });
    getDoc.mockResolvedValueOnce({ data: () => ({ name: "Personal" }) });
    await expect(openPersonalWorkspace(db, user, 1000)).resolves.toMatchObject({ id: "p_ada", role: "owner" });
  });
});
