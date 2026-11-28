import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredTrace } from "@/kernel/kernelStore";

const hooks = vi.hoisted(() => ({ store: null as null | { traces: () => Promise<StoredTrace[]> } }));
vi.mock("@/kernel/runtime", () => ({
  useRuntime: () => ({ traces: [] }),
  getKernelStore: () => hooks.store,
  getModelRoutes: () => null,
}));
vi.mock("@/features/route/useRoute", () => ({ useRoute: () => ({ allowance: { used: 3, limit: 200, left: 197, resetsAt: 0 } }) }));

const trace = (i: number): StoredTrace =>
  ({ taskId: `t${i}`, kind: "hint", target: "device", plannedTarget: "device", startedAt: Date.now() - 1000, firstChunkMs: 800, latencyMs: 1500, inTokensEst: 100, outTokensEst: 50, metered: true, reason: "local-model-ready" }) as unknown as StoredTrace;

// The count-up and spotlight effects need browser APIs jsdom lacks; the numbers are what is under test.
vi.mock("@/components/fx", () => ({
  CountUp: ({ value, suffix }: { value: number; suffix?: string }) => <span>{value}{suffix}</span>,
  SpotlightCard: ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={className}>{children}</div>,
}));

const Wrap = ({ children }: { children: React.ReactNode }) => <MemoryRouter>{children}</MemoryRouter>;

async function load() {
  vi.resetModules();
  return (await import("./UsageTab")).UsageTab;
}

describe("Usage across tab switches", () => {
  beforeEach(() => {
    hooks.store = null;
  });

  it("does not report an empty week while the store is still opening", async () => {
    const UsageTab = await load();
    render(<Wrap><UsageTab /></Wrap>);
    expect(screen.queryByText(/Nothing has run in this period/)).toBeNull();
    hooks.store = { traces: async () => [trace(1), trace(2), trace(3)] };
    expect(await screen.findByText(/AI calls? in 7 days/, {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByText(/Nothing has run in this period/)).toBeNull();
  }, 15_000);

  it("opens again with the numbers it had, not from nothing", async () => {
    const UsageTab = await load();
    const store = { traces: async () => [trace(1), trace(2), trace(3)] };
    hooks.store = store;
    const first = render(<Wrap><UsageTab /></Wrap>);
    expect(await screen.findByText(/AI calls? in 7 days/)).toBeTruthy();
    first.unmount();
    // Back on the tab while the store is slow to answer: the earlier numbers are there at once, not "Loading" and not zero.
    store.traces = () => new Promise<StoredTrace[]>(() => undefined);
    render(<Wrap><UsageTab /></Wrap>);
    expect(screen.getByText(/AI calls? in 7 days/)).toBeTruthy();
    expect(screen.queryByText(/Nothing has run in this period/)).toBeNull();
  });

  it("never shows another person's numbers: a different store starts empty", async () => {
    const UsageTab = await load();
    hooks.store = { traces: async () => [trace(1)] };
    const first = render(<Wrap><UsageTab /></Wrap>);
    expect(await screen.findByText(/AI calls? in 7 days/)).toBeTruthy();
    first.unmount();
    hooks.store = { traces: () => new Promise<StoredTrace[]>(() => undefined) };
    render(<Wrap><UsageTab /></Wrap>);
    expect(screen.queryByText(/AI calls? in 7 days/)).toBeNull();
  });
});
