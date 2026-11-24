import { describe, expect, it } from "vitest";
import { AuthError, classify } from "./errors";

const fail = (code: string) => classify({ code });

describe("sign-in error classes", () => {
  it("keeps a wrong address apart from an expired link: the link is still good", () => {
    expect(fail("auth/invalid-email").failure).toBe("wrong-address");
    expect(fail("auth/invalid-action-code").failure).toBe("expired");
    expect(fail("auth/expired-action-code").failure).toBe("expired");
  });

  it("recognises an address that already has an account", () => {
    expect(fail("auth/email-already-in-use").failure).toBe("exists");
    expect(fail("auth/credential-already-in-use").failure).toBe("exists");
  });

  it("maps cancelled popups and network failures without leaking Firebase codes", () => {
    expect(fail("auth/popup-closed-by-user").failure).toBe("cancelled");
    expect(fail("auth/network-request-failed").failure).toBe("offline");
    expect(fail("auth/something-new").failure).toBe("other");
    expect(classify(new Error("boom"))).toBeInstanceOf(AuthError);
  });
});
