import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CoastFireCard } from "@/components/retirement-projection/coast-fire-card";

// Smoke test for CoastFireCard — covers its distinct deterministic-status
// render branches (no data / unreachable / already_coast / found) plus the
// combined baseline+simulated branch that activates once the shared Coast
// FIRE Monte Carlo result is available.

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("../trpc-mock")).trpc,
}));
import { resetTrpcMock, setQuery, type MockOutput } from "../trpc-mock";

const COAST_FIRE = "projection.computeCoastFire";
type CoastFireResult = NonNullable<MockOutput<typeof COAST_FIRE>>["result"];

beforeEach(() => resetTrpcMock());

// KpiCard always renders a HelpTip for its tooltip prop, which needs a Radix
// TooltipProvider ancestor CoastFireCard doesn't supply on its own (normally
// mounted under the page's provider tree). Stub it out like other tests do.
vi.mock("@/components/ui/help-tip", () => ({ HelpTip: () => null }));

// decumulationDefaults/accumulationOverrides/decumulationOverrides all have
// zod `.default(...)` on the router input schema, so an empty object with
// just snapshotId is a valid CoastFireInput without needing a cast.
const baseInput: Parameters<typeof CoastFireCard>[0]["input"] = {
  snapshotId: 1,
};

function setDeterministic(result: CoastFireResult | null) {
  setQuery(COAST_FIRE, result ? { result } : undefined);
}

describe("CoastFireCard", () => {
  it("renders a placeholder dash while deterministic data is loading", () => {
    setDeterministic(null);
    render(
      <CoastFireCard ageLabel={(age) => `Age ${age}`} input={baseInput} />,
    );
    expect(screen.getByText("Coast FIRE")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("renders 'Not reachable' when deterministic status is unreachable", () => {
    setDeterministic({
      coastFireAge: null,
      status: "unreachable",
      sustainableWithdrawalToday: 0,
      projectedExpensesAtRetirementToday: 0,
    });
    render(
      <CoastFireCard ageLabel={(age) => `Age ${age}`} input={baseInput} />,
    );
    expect(screen.getByText("Not reachable")).toBeInTheDocument();
    expect(
      screen.getByText("Needs contributions through retirement."),
    ).toBeInTheDocument();
  });

  it("says a retiree's 'Not reachable' is the plan failing", () => {
    setDeterministic({
      coastFireAge: null,
      status: "unreachable",
      sustainableWithdrawalToday: 0,
      projectedExpensesAtRetirementToday: 0,
      retired: true,
    });
    render(
      <CoastFireCard ageLabel={(age) => `Age ${age}`} input={baseInput} />,
    );
    expect(screen.getByText("Not reachable")).toBeInTheDocument();
    expect(
      screen.getByText("Already retired: the plan doesn't pass."),
    ).toBeInTheDocument();
  });

  it("with only the simulated answer, a retiree's 'Not reachable' is the plan failing", () => {
    setDeterministic(null);
    const simulated = (retired: boolean) => (
      <CoastFireCard
        ageLabel={(age) => `Age ${age}`}
        input={baseInput}
        coastFireSimulationResult={{
          coastFireAge: null,
          status: "unreachable",
          successRate: 0.6,
          stopNowSuccessRate: 0.6,
          spendingStabilityRate: 0.8,
          confidenceThreshold: 0.9,
          retired,
          warning: null,
          stopNowPenaltyAvoidedShortfallRate: 0,
          stopNowMedianPenaltyAvoidedShortfallPV: 0,
        }}
      />
    );
    const { unmount } = render(simulated(true));
    expect(screen.getByText("Not reachable")).toBeInTheDocument();
    expect(
      screen.getByText("Already retired: the plan doesn't pass."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("— Already retired: the plan doesn't pass"),
    ).toBeInTheDocument();
    unmount();
    render(simulated(false));
    expect(screen.getByText("Not reachable")).toBeInTheDocument();
    expect(screen.getByText("— not reachable")).toBeInTheDocument();
    expect(screen.queryByText(/Already retired/)).not.toBeInTheDocument();
  });

  it("before the run, Baseline's 'already' is marked as Baseline's, in a neutral color, with no ✓", () => {
    setDeterministic({
      coastFireAge: null,
      status: "already_coast",
      sustainableWithdrawalToday: 60000,
      projectedExpensesAtRetirementToday: 50000,
    });
    render(
      <CoastFireCard ageLabel={(age) => `Age ${age}`} input={baseInput} />,
    );
    const headline = screen.getByText("Baseline: already there");
    expect(headline).not.toHaveClass("text-green-500");
    expect(screen.queryByText(/✓/)).toBeNull();
    expect(screen.getByText(/60,000/)).toBeInTheDocument();
  });

  it("before the run, Baseline's year is marked as Baseline's", () => {
    setDeterministic({
      coastFireAge: 52,
      status: "found",
      sustainableWithdrawalToday: 40000,
      projectedExpensesAtRetirementToday: 45000,
    });
    render(
      <CoastFireCard ageLabel={(age) => `Age ${age}`} input={baseInput} />,
    );
    expect(screen.getByText("Baseline: Age 52")).toBeInTheDocument();
    expect(screen.getByText(/vs \$45,000.* expenses/)).toBeInTheDocument();
  });

  it("after the run, the combined answer says when the simulation last ran", () => {
    setDeterministic({
      coastFireAge: null,
      status: "already_coast",
      sustainableWithdrawalToday: 60000,
      projectedExpensesAtRetirementToday: 50000,
    });
    render(
      <CoastFireCard
        ageLabel={(age) => `Age ${age}`}
        input={baseInput}
        coastFireSimulationComputedAt={new Date().toISOString()}
        coastFireSimulationResult={{
          coastFireAge: null,
          status: "already_coast",
          successRate: 0.95,
          stopNowSuccessRate: 0.95,
          spendingStabilityRate: 0.8,
          confidenceThreshold: 0.9,
          retired: false,
          warning: null,
          stopNowPenaltyAvoidedShortfallRate: 0,
          stopNowMedianPenaltyAvoidedShortfallPV: 0,
        }}
      />,
    );
    expect(screen.getByText("Already ✓")).toHaveClass("text-green-500");
    expect(screen.queryByText(/^Baseline:/)).toBeNull();
    expect(
      screen.getByText("Simulated, last run just now"),
    ).toBeInTheDocument();
  });

  it("renders the combined baseline+simulated status once the MC result is available", () => {
    setDeterministic({
      coastFireAge: 52,
      status: "found",
      sustainableWithdrawalToday: 40000,
      projectedExpensesAtRetirementToday: 45000,
    });
    render(
      <CoastFireCard
        ageLabel={(age) => `Age ${age}`}
        input={baseInput}
        coastFireSimulationResult={{
          coastFireAge: 55,
          status: "found",
          successRate: 0.92,
          stopNowSuccessRate: 0.6,
          spendingStabilityRate: 0.8,
          confidenceThreshold: 0.9,
          retired: false,
          warning: null,
          stopNowPenaltyAvoidedShortfallRate: 0,
          stopNowMedianPenaltyAvoidedShortfallPV: 0,
        }}
      />,
    );
    // Both "found" -> shows the more conservative (later) age (55).
    expect(screen.getByText("Age 55")).toBeInTheDocument();
    // Simulated detail line renders the stop-now success rate.
    expect(screen.getByText(/60% simulated/)).toBeInTheDocument();
  });

  it("prints a stop-now rate below the bar rounded down, never as the bar", () => {
    setDeterministic({
      coastFireAge: 52,
      status: "found",
      sustainableWithdrawalToday: 40000,
      projectedExpensesAtRetirementToday: 45000,
    });
    render(
      <CoastFireCard
        ageLabel={(age) => `Age ${age}`}
        input={baseInput}
        coastFireSimulationResult={{
          coastFireAge: 55,
          status: "found",
          successRate: 0.92,
          stopNowSuccessRate: 0.896,
          spendingStabilityRate: 0.8,
          confidenceThreshold: 0.9,
          retired: false,
          warning: null,
          stopNowPenaltyAvoidedShortfallRate: 0,
          stopNowMedianPenaltyAvoidedShortfallPV: 0,
        }}
      />,
    );
    expect(screen.getByText(/89% simulated/)).toBeInTheDocument();
  });

  it("a retiree whose plan passes at fixed returns but fails simulated says so, not 'the plan doesn't pass'", () => {
    setDeterministic({
      coastFireAge: 70,
      status: "already_coast",
      sustainableWithdrawalToday: 60000,
      projectedExpensesAtRetirementToday: 50000,
      retired: true,
    });
    render(
      <CoastFireCard
        ageLabel={(age) => `Age ${age}`}
        input={baseInput}
        coastFireSimulationResult={{
          coastFireAge: null,
          status: "unreachable",
          successRate: 0.6,
          stopNowSuccessRate: 0.6,
          spendingStabilityRate: 0.8,
          confidenceThreshold: 0.9,
          retired: false,
          warning: null,
          stopNowPenaltyAvoidedShortfallRate: 0,
          stopNowMedianPenaltyAvoidedShortfallPV: 0,
        }}
      />,
    );
    expect(screen.getByText("Not reachable")).toBeInTheDocument();
    expect(
      screen.getByText("Baseline says reachable but simulated outcomes fail."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Already retired/)).not.toBeInTheDocument();
  });

  it("shows the loading indicator while the MC result is still fetching", () => {
    setDeterministic({
      coastFireAge: 52,
      status: "found",
      sustainableWithdrawalToday: 40000,
      projectedExpensesAtRetirementToday: 45000,
    });
    render(
      <CoastFireCard
        ageLabel={(age) => `Age ${age}`}
        input={baseInput}
        coastFireSimulationLoading
        coastFireSimulationResult={undefined}
      />,
    );
    expect(screen.getByText("Running simulations...")).toBeInTheDocument();
  });

  describe("before the Coast FIRE run", () => {
    const found = {
      coastFireAge: 52,
      status: "found" as const,
      sustainableWithdrawalToday: 40000,
      projectedExpensesAtRetirementToday: 45000,
    };

    it("says the simulated answer hasn't run and offers Run, which starts the shared run", () => {
      setDeterministic(found);
      const onRunSimulation = vi.fn();
      render(
        <CoastFireCard
          ageLabel={(age) => `Age ${age}`}
          input={baseInput}
          onRunSimulation={onRunSimulation}
        />,
      );
      expect(screen.getByText(/not run yet/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Run" }));
      expect(onRunSimulation).toHaveBeenCalledTimes(1);
    });

    it("offers no Run while the run is in progress", () => {
      setDeterministic(found);
      render(
        <CoastFireCard
          ageLabel={(age) => `Age ${age}`}
          input={baseInput}
          onRunSimulation={() => {}}
          coastFireSimulationLoading
        />,
      );
      expect(screen.getByText("Running simulations...")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Run" })).toBeNull();
    });

    it("keeps the not-configured line in place of Run", () => {
      setDeterministic(found);
      render(
        <CoastFireCard
          ageLabel={(age) => `Age ${age}`}
          input={baseInput}
          onRunSimulation={() => {}}
          coastFireSimulationNotConfigured="no_presets"
        />,
      );
      expect(screen.getByText(/No simulation preset/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Run" })).toBeNull();
    });

    it("offers no Run where the card has no run to start (the Baseline-only hero)", () => {
      setDeterministic(found);
      render(
        <CoastFireCard ageLabel={(age) => `Age ${age}`} input={baseInput} />,
      );
      expect(screen.queryByRole("button", { name: "Run" })).toBeNull();
      expect(screen.queryByText(/not run yet/)).toBeNull();
    });
  });

  it("offers no Run once the run is here", () => {
    setDeterministic({
      coastFireAge: 52,
      status: "found",
      sustainableWithdrawalToday: 40000,
      projectedExpensesAtRetirementToday: 45000,
    });
    render(
      <CoastFireCard
        ageLabel={(age) => `Age ${age}`}
        input={baseInput}
        onRunSimulation={() => {}}
        coastFireSimulationResult={{
          coastFireAge: 55,
          status: "found",
          successRate: 0.92,
          stopNowSuccessRate: 0.6,
          spendingStabilityRate: 0.8,
          confidenceThreshold: 0.9,
          retired: false,
          warning: null,
          stopNowPenaltyAvoidedShortfallRate: 0,
          stopNowMedianPenaltyAvoidedShortfallPV: 0,
        }}
      />,
    );
    expect(screen.queryByRole("button", { name: "Run" })).toBeNull();
    expect(screen.queryByText(/not run yet/)).toBeNull();
  });

  it("says why there's no simulated answer when the Simulation can't run", () => {
    setDeterministic({
      coastFireAge: 52,
      status: "found",
      sustainableWithdrawalToday: 40000,
      projectedExpensesAtRetirementToday: 45000,
    });
    render(
      <CoastFireCard
        ageLabel={(age) => `Age ${age}`}
        input={baseInput}
        coastFireSimulationNotConfigured="no_presets"
      />,
    );
    expect(screen.getByText(/No simulation preset/)).toBeInTheDocument();
    expect(screen.queryByText(/Not reachable/)).not.toBeInTheDocument();
  });
});
