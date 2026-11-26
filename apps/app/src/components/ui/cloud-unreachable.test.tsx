import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isCloudRefusal } from "@/jobs/labels";

let online = true;
vi.mock("@/kernel/runtime", () => ({ useRuntime: () => ({ online }) }));
import { CloudUnreachable } from "./cloud-unreachable";

beforeEach(() => (online = true));

describe("CloudUnreachable", () => {
  it("says plainly that the cloud is out of reach, what still works here, and offers Retry", async () => {
    const retry = vi.fn();
    render(<CloudUnreachable works="Your sources still work on this device." onRetry={retry} />);
    expect(screen.getByRole("alert").textContent).toContain("The cloud isn't reachable right now.");
    expect(screen.getByRole("alert").textContent).toContain("Your sources still work on this device.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("says offline when the device is offline, and has no Retry when none is given", () => {
    online = false;
    render(<CloudUnreachable works="Everything else works." />);
    expect(screen.getByRole("alert").textContent).toContain("You are offline.");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("never shows a code or a service text", () => {
    render(<CloudUnreachable works="Fine." onRetry={() => {}} />);
    expect(screen.getByRole("alert").textContent).not.toMatch(/403|permission|firebase|https?:/i);
  });
});

describe("isCloudRefusal", () => {
  it.each([
    "FirebaseError: AI/api-not-enabled 403 permission denied https://x",
    "Failed to fetch",
    "429 quota exceeded",
    "The model stayed busy",
    "App Check token rejected",
    "503 service unavailable",
  ])("is true for %s", (message) => expect(isCloudRefusal(message)).toBe(true));

  it.each(["Choose a text file (.txt or .md) or a PDF.", "That photo is over 25 MB.", "Write or paste some text first.", "", undefined])("is false for %s", (message) => expect(isCloudRefusal(message)).toBe(false));
});

describe("isCloudRefusal, what this machine returns today", () => {
  it("counts an invalid key or a refused fetch as the cloud being out of reach", () => {
    expect(isCloudRefusal("AI: Error fetching from https://firebasevertexai.googleapis.com/v1beta/x: [400 ] API key not valid. Please pass a valid API key.")).toBe(true);
  });
  it("does not hide a bug in the app's own request", () => {
    expect(isCloudRefusal("AI: Error fetching from https://x: [400 ] too many states for serving")).toBe(false);
  });
});
