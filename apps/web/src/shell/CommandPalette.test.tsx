// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { Calendar } from "lucide-react";
import { PackSchema } from "@learning-os/schema";
import { createKernel, type Env, type Kernel } from "@learning-os/kernel";
import { createFakeAdapter, testEnv, type FakeAdapter } from "../../../../packages/kernel/src/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { event, stateFrom } from "@/study/testing";
import { buildCatalog } from "./intents";

const world = vi.hoisted(() => ({
  kernel: null as Kernel | null,
  online: true,
  mic: { stop: async () => ({ mimeType: "audio/webm", base64: "AAAA", durationMs: 1500 }) as unknown, started: 0, fail: null as null | { failure: string } },
}));
vi.mock("@/ai/runtime", () => ({
  getKernel: () => world.kernel,
  useRuntime: () => ({ device: "ready", online: world.online }),
  cancelQueued: vi.fn(async () => undefined),
  onQueuedJobDone: () => () => undefined,
}));
vi.mock("@/study/recorder", () => ({
  recordingSupported: () => true,
  startRecording: async () => {
    if (world.mic.fail) throw Object.assign(new Error("no"), world.mic.fail);
    world.mic.started++;
    return { stop: () => world.mic.stop(), cancel: () => undefined, level: () => 0.4 };
  },
}));

const { CommandPalette } = await import("./CommandPalette");

const pack = PackSchema.parse(sample);
const NOW = Date.now();
const DAY = 86_400_000;
const catalog = buildCatalog(
  [
    {
      workspaceId: "w",
      pack,
      state: stateFrom([
        event({ type: "explained", conceptId: "variables-expressions", ts: NOW - 3 * DAY }),
        event({ type: "answered", conceptId: "one-step-equations", questionId: "q-one-add", outcome: "incorrect", ts: NOW - 3 * DAY + 1000 }),
      ]),
    },
  ],
  NOW,
);

const untouched = buildCatalog([{ workspaceId: "w", pack, state: stateFrom([]) }], NOW);

const ITEMS = [{ id: "app-today", group: "Go to" as const, label: "Today", hint: "App", icon: Calendar, to: "/w/w/today" }];

let adapter: FakeAdapter;
/** The model's answer to each kind of call: the classifier answers `intent`, transcription answers `heard`. */
function setup(options: { intent?: string; heard?: string; env?: Partial<Env>; nothingStudied?: boolean } = {}) {
  const env = testEnv(options.env);
  adapter = createFakeAdapter((req) => {
    if (req.parts.some((part) => part.type === "file")) return { text: options.heard ?? "", source: "cloud" };
    return { text: options.intent ?? "none", source: env.device === "ready" ? "device" : "cloud" };
  }, "device");
  world.kernel = createKernel({ adapter, env: () => env, limits: { buckets: false, retry: false } });
  world.online = env.online;
  const user = userEvent.setup();

  function Where() {
    const { pathname, search } = useLocation();
    return <p data-testid="where">{pathname + search}</p>;
  }
  const view = render(
    <MemoryRouter initialEntries={["/w/w/today?palette=1"]}>
      <CommandPalette items={ITEMS} loadCatalog={async () => (options.nothingStudied ? untouched : catalog)} workspaceId="w" hasTeacherTests={false} />
      <Where />
    </MemoryRouter>,
  );
  return { user, view };
}
const where = () => screen.getByTestId("where").textContent;
const classifyCalls = () => adapter.calls.filter((call) => !call.parts.some((part) => part.type === "file")).length;

beforeEach(() => {
  world.mic.fail = null;
  world.mic.started = 0;
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => {
  cleanup();
  world.kernel = null;
});

describe("command palette: typed requests", () => {
  it("plain navigation matches at once and asks no model", async () => {
    const { user } = setup();
    await user.type(await screen.findByRole("combobox"), "Today");
    expect(await screen.findByRole("option", { name: /Today/ })).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(where()).toBe("/w/w/today");
    expect(adapter.calls).toHaveLength(0);
  });

  it("understands “quiz me on …” on the device, shows the action and where it ran, and runs nothing until Enter", async () => {
    const { user } = setup({ intent: "quiz" });
    await user.type(await screen.findByRole("combobox"), "quiz me on two step equations");
    const option = await screen.findByRole("option", { name: /Quiz me on Solving two-step equations/ }, { timeout: 4000 });
    expect(screen.getByText(/Understood on this device\. Nothing changes until you press Enter\./)).toBeTruthy();
    expect(option.textContent).toContain("Runs on this device");
    expect(where()).toContain("palette=1");
    await user.keyboard("{Enter}");
    expect(where()).toBe("/w/w/packs/sample-math-8/practice/two-step-equations");
    expect(adapter.calls[0]!.mode).toBe("PREFER_ON_DEVICE");
  });

  it("an action that changes progress shows what it will do and waits for a second Enter", async () => {
    const { user } = setup({ intent: "test" });
    await user.type(await screen.findByRole("combobox"), "start a test");
    await screen.findByRole("option", { name: /Start a practice test on Linear equations/ }, { timeout: 4000 });
    await user.keyboard("{Enter}");
    expect(await screen.findByText(/Start a practice test on Linear equations\? Your answers count toward your progress\./)).toBeTruthy();
    expect(where()).toContain("palette=1");
    await user.keyboard("{Enter}");
    expect(where()).toBe("/w/w/packs/sample-math-8/practice");
  });

  it("says plainly when the request is understood but there is nothing to open", async () => {
    const { user } = setup({ intent: "cards", nothingStudied: true });
    await user.type(await screen.findByRole("combobox"), "review my cards now");
    expect(await screen.findByText("No cards are due. You're up to date.", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Review/ })).toBeNull();
  });

  it("an unknown or empty answer shows the couldn't-understand line", async () => {
    const { user } = setup({ intent: "none" });
    await user.type(await screen.findByRole("combobox"), "blorp zxcv qwerty");
    expect(await screen.findByText(/We couldn't work that out/, {}, { timeout: 4000 })).toBeTruthy();
  });

  it("offline with no local model it asks nothing and says free text needs the internet", async () => {
    const { user } = setup({ env: { online: false, device: "unavailable" } });
    await user.type(await screen.findByRole("combobox"), "quiz me on fractions");
    expect(await screen.findByText(/Free text needs the internet/)).toBeTruthy();
    expect(classifyCalls()).toBe(0);
  });
});

describe("command palette: search in your packs", () => {
  it("lists matching concepts found by search, offline, with no model call, and opens one", async () => {
    const { user } = setup({ env: { online: false, device: "unavailable" } });
    await user.type(await screen.findByRole("combobox"), "variables");
    const option = await screen.findByRole("option", { name: /Variables and expressions/ }, { timeout: 4000 });
    expect(await screen.findByText("Found by search.")).toBeTruthy();
    expect(adapter.calls).toHaveLength(0);
    await user.click(option);
    expect(where()).toBe("/w/w/packs/sample-math-8/learn/variables-expressions");
  });
});

describe("command palette: voice", () => {
  const speak = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole("button", { name: /Speak a command/ }));
    await screen.findByRole("button", { name: "Stop listening" });
    await user.click(screen.getByRole("button", { name: "Stop listening" }));
  };

  it("fills the input with the transcribed words, understands them like typed ones, and runs nothing by itself", async () => {
    const { user } = setup({ heard: "open my weak concepts", intent: "weak" });
    await speak(user);
    await waitFor(() => expect((screen.getByRole("combobox") as HTMLInputElement).value).toBe("open my weak concepts"));
    expect(screen.getByText("Your words were transcribed in the cloud.")).toBeTruthy();
    // The recording is cloud speech-to-text, never queued.
    const transcribe = adapter.calls.find((call) => call.parts.some((part) => part.type === "file"))!;
    expect(transcribe.mode).toBe("ONLY_IN_CLOUD");
    await screen.findByRole("option", { name: /Open my weak concepts/ }, { timeout: 4000 });
    expect(where()).toContain("palette=1");
    await user.keyboard("{Enter}");
    expect(where()).toBe("/w/w/progress");
  });

  it("typing after speaking drops the “transcribed in the cloud” note", async () => {
    const { user } = setup({ heard: "today" });
    await speak(user);
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByText("Your words were transcribed in the cloud.");
    await user.type(screen.getByRole("combobox"), "x");
    await waitFor(() => expect(within(dialog).queryByText("Your words were transcribed in the cloud.")).toBeNull());
  });

  it("offline, voice is not queued: it says to type instead and starts no recording", async () => {
    const { user } = setup({ env: { online: false } });
    await user.click(await screen.findByRole("button", { name: /Speak a command/ }));
    expect(await screen.findByText("Voice commands need a connection. Type your command instead.")).toBeTruthy();
    expect(world.mic.started).toBe(0);
  });

  it("microphone permission denied disables the mic and explains; typing still works", async () => {
    world.mic.fail = { failure: "denied" };
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: /Speak a command/ }));
    expect(await screen.findByText(/The microphone is off for this site/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Voice commands unavailable" }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByRole("combobox"), "Today");
    expect(await screen.findByRole("option", { name: /Today/ })).toBeTruthy();
  });

  it("holding Ctrl+Space listens and releasing stops; Escape while listening stops before it closes", async () => {
    const { user } = setup({ heard: "today" });
    await screen.findByRole("combobox");
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", ctrlKey: true }));
    });
    await screen.findByRole("button", { name: "Stop listening" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect((screen.getByRole("combobox") as HTMLInputElement).value).toBe("today"));
    // The palette is still open: the first Escape only stopped listening.
    expect(where()).toContain("palette=1");
  });
});
