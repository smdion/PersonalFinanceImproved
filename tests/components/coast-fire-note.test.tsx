import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { resetTrpcMock, setQuery } from "./trpc-mock";

// The Contributions page's Coast FIRE note reads computeCoastFire and the
// dashboard projection through the shared tRPC mock.
vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));
vi.mock("@/lib/hooks/use-plan-engine-input", () => ({
  usePlanEngineInput: () => ({ input: {}, ready: true }),
}));
vi.mock("@/lib/hooks/use-dashboard-projection", () => ({
  useDashboardProjection: () => ({ data: undefined }),
}));

import { CoastFireNote } from "@/components/contributions/coast-fire-note";

afterEach(() => {
  resetTrpcMock();
});

describe("CoastFireNote", () => {
  it("shows what Coast FIRE's projection left out, once", () => {
    setQuery("projection.computeCoastFire", {
      result: { status: "found", coastFireAge: 50, retired: false },
      notes: ["A Coast FIRE note"],
    });
    render(<CoastFireNote />);
    expect(screen.getByText(/contributions could stop/)).toBeInTheDocument();
    expect(screen.getAllByText("A Coast FIRE note")).toHaveLength(1);
  });

  // Before the Simulation runs the page has Baseline's answer only, and says
  // so, as the Retirement card does.
  it("marks Baseline's age as Baseline's before the Simulation runs", () => {
    setQuery("projection.computeCoastFire", {
      result: { status: "found", coastFireAge: 50, retired: false },
      notes: [],
    });
    render(<CoastFireNote />);
    expect(
      screen.getByText(
        /^Baseline: contributions could stop in age 50 and retirement would still work, on average returns \(the Simulation can be stricter\)/,
      ),
    ).toBeInTheDocument();
  });

  it("marks Baseline's 'already' as Baseline's before the Simulation runs", () => {
    setQuery("projection.computeCoastFire", {
      result: { status: "already_coast", coastFireAge: 40, retired: false },
      notes: [],
    });
    render(<CoastFireNote />);
    expect(
      screen.getByText(/^Baseline: contributions could stop today/),
    ).toBeInTheDocument();
  });

  it("says the Retirement card's combined answer once the Simulation has run", () => {
    setQuery("projection.computeCoastFire", {
      result: { status: "found", coastFireAge: 50, retired: false },
      notes: [],
    });
    setQuery("projection.computeCoastFireSimulation", {
      result: { status: "found", coastFireAge: 55, retired: false },
      computedAt: "2026-01-01T00:00:00.000Z",
    });
    render(<CoastFireNote />);
    expect(
      screen.getByText(
        /^Contributions could stop in age 55 and retirement would still work, on average returns and in the Simulation/,
      ),
    ).toBeInTheDocument();
  });

  it("says when only the Simulation fails", () => {
    setQuery("projection.computeCoastFire", {
      result: { status: "found", coastFireAge: 50, retired: false },
      notes: [],
    });
    setQuery("projection.computeCoastFireSimulation", {
      result: { status: "unreachable", coastFireAge: null, retired: false },
      computedAt: "2026-01-01T00:00:00.000Z",
    });
    render(<CoastFireNote />);
    expect(
      screen.getByText(
        /^Your projection works on average returns, but not in the Simulation/,
      ),
    ).toBeInTheDocument();
  });

  it("says a retiree's unreachable answer is the plan failing", () => {
    setQuery("projection.computeCoastFire", {
      result: { status: "unreachable", coastFireAge: null, retired: true },
      notes: [],
    });
    render(<CoastFireNote />);
    expect(
      screen.getByText(/^Already retired: the plan doesn't pass/),
    ).toBeInTheDocument();
  });
});
