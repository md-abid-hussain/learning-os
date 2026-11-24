import { describe, expect, it } from "vitest";
import { inviteProblem, inviteToken, parseInvite, type InviteView } from "./groups";

const WS = "w_abcdefghijklmnop";
const CODE = "c".repeat(22);
const base: InviteView = { workspaceName: "Physics", role: "learner", batchIds: [], expiresAt: 2_000, maxUses: 3, uses: 0, disabled: false };

describe("parseInvite", () => {
  it("reads a full link, a bare token and pasted text around a link", () => {
    const token = inviteToken(WS, CODE);
    expect(parseInvite(`https://example.com/join/${token}`)).toEqual({ workspaceId: WS, code: CODE });
    expect(parseInvite(token)).toEqual({ workspaceId: WS, code: CODE });
    expect(parseInvite(`  https://x.test/join/${token}/?utm=1#top `)).toEqual({ workspaceId: WS, code: CODE });
  });
  it("rejects anything that is not an invite", () => {
    for (const bad of ["", "hello", "https://x.test/join/short.code", `${WS}`, `${WS}.${"c".repeat(5)}`]) expect(parseInvite(bad)).toBeNull();
  });
});

describe("inviteProblem", () => {
  it("checks turned off, then expired, then used up", () => {
    expect(inviteProblem({ ...base, disabled: true, expiresAt: 0 }, 1_000)).toBe("invalid");
    expect(inviteProblem({ ...base, expiresAt: 1_000 }, 1_000)).toBe("expired");
    expect(inviteProblem({ ...base, uses: 3 }, 1_000)).toBe("used-up");
    expect(inviteProblem(base, 1_000)).toBeNull();
  });
});
