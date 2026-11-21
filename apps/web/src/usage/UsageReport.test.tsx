// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { UsageReport, byFeature } from "./UsageReport";
import { summarizeUsage, type CountedTrace } from "./usageStats";

const t = (over: Partial<CountedTrace> = {}): CountedTrace => ({
  kind: "explain",
  target: "device",
  fellBack: false,
  reason: "local-model-ready",
  startedAt: 1,
  firstChunkMs: 400,
  latencyMs: 2000,
  inTokensEst: 1000,
  outTokensEst: 200,
  ...over,
});

afterEach(cleanup);

describe("UsageReport", () => {
  const stats = summarizeUsage([t(), t(), t(), t({ target: "cloud", kind: "grade", reason: "escalated-low-confidence", fellBack: true })]);

  it("says nothing has run when there are no runs", () => {
    render(<UsageReport stats={summarizeUsage([])} showMoney />);
    expect(screen.getByText(/Nothing has run in this period/)).toBeTruthy();
  });

  it("shows the share, the escalation and, for admins only, the estimate with its assumption", () => {
    const { unmount } = render(<UsageReport stats={stats} showMoney />);
    expect(screen.getByText("75%")).toBeTruthy();
    expect(screen.getByText(/Estimated cloud cost avoided \[est\.\]/)).toBeTruthy();
    expect(screen.getByText(/assumed list price of \$0\.30 per million input tokens/)).toBeTruthy();
    expect(screen.getAllByText(/the device was unsure/).length).toBeGreaterThan(0);
    unmount();
    render(<UsageReport stats={stats} showMoney={false} />);
    expect(screen.queryByText(/cost avoided/)).toBeNull();
    expect(screen.queryByText(/assumed list price/)).toBeNull();
  });

  it("shows 'Not enough answers yet' rather than a speed from a few answers", () => {
    render(<UsageReport stats={stats} showMoney={false} />);
    expect(screen.getAllByText(/Not enough answers yet/).length).toBeGreaterThan(0);
  });
});

describe("byFeature", () => {
  it("merges the pack-build kinds into one row", () => {
    const rows = byFeature([
      { kind: "pack.outline", device: 0, cloud: 2 },
      { kind: "pack.section", device: 1, cloud: 3 },
      { kind: "hint", device: 4, cloud: 0 },
    ]);
    expect(rows).toEqual([
      { label: "Pack builds", device: 1, cloud: 5 },
      { label: "Hints", device: 4, cloud: 0 },
    ]);
  });
});
